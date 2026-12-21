package main

import (
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
)

const modID = "vroid_avatar"

var busy atomic.Int32

func installBusy() bool { return busy.Load() > 0 }

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func registerAPI(mux *http.ServeMux) {
	mux.HandleFunc("/api/ping", func(w http.ResponseWriter, r *http.Request) {
		touchPing()
		writeJSON(w, 200, map[string]bool{"ok": true})
	})

	mux.HandleFunc("/api/info", func(w http.ResponseWriter, r *http.Request) {
		touchPing()
		cfg := loadConfig()
		path, detected := "", false
		if opts.noitaPath != "" {
			path = opts.noitaPath
		} else if cfg.NoitaPath != "" && isNoitaDir(cfg.NoitaPath) {
			path = cfg.NoitaPath
		} else if p := detectNoita(); p != "" {
			path, detected = p, true
		}
		writeJSON(w, 200, map[string]any{
			"version":      appVersion,
			"noitaPath":    path,
			"detected":     detected,
			"noitaRunning": noitaRunning(),
			"saveDir":      noitaSaveDir(),
		})
	})

	mux.HandleFunc("/api/pick-folder", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, 405, map[string]string{"error": "POST only"})
			return
		}
		touchPing()
		busy.Add(1)
		defer busy.Add(-1)
		p, err := pickFolder("Select your Noita folder (the one that contains noita.exe)")
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": err.Error()})
			return
		}
		// accept the mods folder or noita.exe's folder
		if p != "" && !isNoitaDir(p) && isNoitaDir(filepath.Dir(p)) {
			p = filepath.Dir(p)
		}
		writeJSON(w, 200, map[string]any{"path": p, "valid": p != "" && isNoitaDir(p)})
	})

	mux.HandleFunc("/api/install", handleInstall)
}

func handleInstall(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, 405, map[string]any{"ok": false, "error": "POST only"})
		return
	}
	touchPing()
	busy.Add(1)
	defer busy.Add(-1)
	fmt.Println("Installing the mod ...")
	defer fmt.Println("Install request finished.")

	if err := r.ParseMultipartForm(512 << 20); err != nil {
		writeJSON(w, 400, map[string]any{"ok": false, "error": "bad upload: " + err.Error()})
		return
	}
	noitaPath := strings.TrimSpace(r.FormValue("noitaPath"))
	noitaPath = strings.Trim(noitaPath, `"`)
	if noitaPath == "" {
		noitaPath = detectNoita()
	}
	if noitaPath == "" {
		writeJSON(w, 400, map[string]any{"ok": false, "error": "Noita was not found. Press \"Browse...\" and select the folder that contains noita.exe."})
		return
	}
	if !isNoitaDir(noitaPath) {
		writeJSON(w, 400, map[string]any{"ok": false, "error": fmt.Sprintf("noita.exe was not found in %s. Select the folder that contains noita.exe.", noitaPath)})
		return
	}

	atlas, _, err := r.FormFile("atlas")
	if err != nil {
		writeJSON(w, 400, map[string]any{"ok": false, "error": "missing atlas"})
		return
	}
	defer atlas.Close()
	data, _, err := r.FormFile("data")
	if err != nil {
		writeJSON(w, 400, map[string]any{"ok": false, "error": "missing avatar data"})
		return
	}
	defer data.Close()

	modDir := filepath.Join(noitaPath, "mods", modID)
	// start from an empty folder so files of older versions do not linger
	if err := removeOldMod(modDir); err != nil {
		writeJSON(w, 500, map[string]any{"ok": false, "error": "could not remove the previously installed version (" + err.Error() + "). Close Noita and try again."})
		return
	}
	if err := writeModTemplate(modDir); err != nil {
		writeJSON(w, 500, map[string]any{"ok": false, "error": "could not write the mod: " + err.Error()})
		return
	}
	if err := writeFileFrom(filepath.Join(modDir, "files", "avatar_atlas.png"), atlas); err != nil {
		writeJSON(w, 500, map[string]any{"ok": false, "error": "could not write the atlas: " + err.Error()})
		return
	}
	if err := writeFileFrom(filepath.Join(modDir, "files", "avatar_data.lua"), data); err != nil {
		writeJSON(w, 500, map[string]any{"ok": false, "error": "could not write the avatar data: " + err.Error()})
		return
	}

	cfg := loadConfig()
	cfg.NoitaPath = noitaPath
	saveConfig(cfg)

	msg := "The mod was installed to " + modDir + "."
	if r.FormValue("enable") == "1" {
		changed, err := enableMod(modID)
		switch {
		case err != nil:
			msg += " Could not enable it automatically (" + err.Error() + "): open Noita > Mods and enable \"VRoid Avatar\"."
		case changed:
			msg += " It is enabled in Noita's mod list."
		default:
			msg += " It was already enabled."
		}
		if noitaRunning() {
			msg += " Noita is running: restart it (and check that \"VRoid Avatar\" is enabled under Mods) to see the new avatar."
		} else {
			msg += " Start Noita and begin a new game or continue: your avatar replaces the wizard."
		}
	} else {
		msg += " Enable \"VRoid Avatar\" in Noita's Mods menu."
	}
	writeJSON(w, 200, map[string]any{"ok": true, "modDir": modDir, "message": msg})
}

func writeFileFrom(path string, src io.Reader) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp := path + ".tmp"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	if _, err := io.Copy(f, src); err != nil {
		f.Close()
		os.Remove(tmp)
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	os.Remove(path)
	return os.Rename(tmp, path)
}

// writeModTemplate copies the embedded mod (init.lua, shaders, settings...) into modDir.
// Generated files (atlas, avatar data) are written by the caller.
// removeOldMod deletes a previous install of this mod. It only touches a folder named after this mod
// inside a "mods" folder, and only if it looks like this mod (or is empty).
func removeOldMod(modDir string) error {
	st, err := os.Stat(modDir)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if !st.IsDir() || filepath.Base(modDir) != modID || filepath.Base(filepath.Dir(modDir)) != "mods" {
		return fmt.Errorf("unexpected path %s", modDir)
	}
	entries, _ := os.ReadDir(modDir)
	if len(entries) > 0 {
		xml, err := os.ReadFile(filepath.Join(modDir, "mod.xml"))
		if err != nil || !strings.Contains(string(xml), "VRoid Avatar") {
			return fmt.Errorf("%s does not look like the VRoid Avatar mod, not deleting it", modDir)
		}
	}
	// move it aside first: a rename either fully succeeds or leaves everything as it was
	// (outside "mods", so a leftover copy never shows up in Noita's mod list)
	trash := filepath.Join(filepath.Dir(filepath.Dir(modDir)), "."+modID+"_old")
	os.RemoveAll(trash)
	if err := os.Rename(modDir, trash); err != nil {
		return err
	}
	if err := os.RemoveAll(trash); err != nil {
		fmt.Println("note: could not delete", trash+":", err)
	}
	return nil
}

func writeModTemplate(modDir string) error {
	root := "embed/mod"
	return fs.WalkDir(modFS, root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel := strings.TrimPrefix(strings.TrimPrefix(p, root), "/")
		target := filepath.Join(modDir, filepath.FromSlash(rel))
		if d.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		f, err := modFS.Open(p)
		if err != nil {
			return err
		}
		defer f.Close()
		return writeFileFrom(target, f)
	})
}

// ---------------------------------------------------------------------------------------------
// small persistent config (remembers the Noita folder)

type appConfig struct {
	NoitaPath string `json:"noitaPath"`
}

func configPath() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "VRoidNoita", "config.json")
}

func loadConfig() appConfig {
	var c appConfig
	if p := configPath(); p != "" {
		if b, err := os.ReadFile(p); err == nil {
			json.Unmarshal(b, &c)
		}
	}
	return c
}

func saveConfig(c appConfig) {
	p := configPath()
	if p == "" {
		return
	}
	os.MkdirAll(filepath.Dir(p), 0o755)
	b, _ := json.MarshalIndent(c, "", "  ")
	os.WriteFile(p, b, 0o644)
}
