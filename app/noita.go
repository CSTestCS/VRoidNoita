package main

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
)

const noitaAppID = "881100"

func isNoitaDir(p string) bool {
	if p == "" {
		return false
	}
	for _, exe := range []string{"noita.exe", "noita_dev.exe"} {
		if st, err := os.Stat(filepath.Join(p, exe)); err == nil && !st.IsDir() {
			return true
		}
	}
	return false
}

var vdfPathRe = regexp.MustCompile(`"path"\s+"([^"]+)"`)

// steamLibraries returns every Steam library folder listed in libraryfolders.vdf.
func steamLibraries(steamRoot string) []string {
	libs := []string{steamRoot}
	for _, vdf := range []string{
		filepath.Join(steamRoot, "steamapps", "libraryfolders.vdf"),
		filepath.Join(steamRoot, "config", "libraryfolders.vdf"),
	} {
		b, err := os.ReadFile(vdf)
		if err != nil {
			continue
		}
		for _, m := range vdfPathRe.FindAllStringSubmatch(string(b), -1) {
			libs = append(libs, strings.ReplaceAll(m[1], `\\`, `\`))
		}
	}
	return libs
}

// detectNoita finds the Steam install folder of Noita, or "".
func detectNoita() string {
	var roots []string
	roots = append(roots, steamRootsFromRegistry()...)
	if runtime.GOOS == "windows" {
		for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles"} {
			if v := os.Getenv(env); v != "" {
				roots = append(roots, filepath.Join(v, "Steam"))
			}
		}
	} else if home, err := os.UserHomeDir(); err == nil {
		roots = append(roots, filepath.Join(home, ".steam", "steam"), filepath.Join(home, ".local", "share", "Steam"))
	}
	seen := map[string]bool{}
	for _, root := range roots {
		for _, lib := range steamLibraries(root) {
			key := strings.ToLower(filepath.Clean(lib))
			if seen[key] {
				continue
			}
			seen[key] = true
			p := filepath.Join(lib, "steamapps", "common", "Noita")
			if isNoitaDir(p) {
				return p
			}
		}
	}
	if runtime.GOOS == "windows" {
		for c := 'C'; c <= 'Z'; c++ {
			for _, rel := range []string{`SteamLibrary\steamapps\common\Noita`, `Steam\steamapps\common\Noita`, `Games\Steam\steamapps\common\Noita`, `Program Files (x86)\Steam\steamapps\common\Noita`, `Program Files\Steam\steamapps\common\Noita`} {
				p := fmt.Sprintf(`%c:\%s`, c, rel)
				if isNoitaDir(p) {
					return p
				}
			}
		}
	}
	return ""
}

// noitaSaveDir is the folder that contains save00 (where mod_config.xml lives).
func noitaSaveDir() string {
	if opts.saveDir != "" {
		return opts.saveDir
	}
	if runtime.GOOS == "windows" {
		if up := os.Getenv("USERPROFILE"); up != "" {
			return filepath.Join(up, "AppData", "LocalLow", "Nolla_Games_Noita")
		}
	}
	if home, err := os.UserHomeDir(); err == nil {
		// Proton prefix
		return filepath.Join(home, ".steam", "steam", "steamapps", "compatdata", noitaAppID, "pfx", "drive_c", "users", "steamuser", "AppData", "LocalLow", "Nolla_Games_Noita")
	}
	return ""
}

var modEntryRe = regexp.MustCompile(`(?s)<Mod\b[^>]*?\bname="([^"]*)"[^>]*>`)
var enabledAttrRe = regexp.MustCompile(`\benabled="[^"]*"`)

// enableMod sets enabled="1" for the mod in save00/mod_config.xml, adding the entry if needed.
// Returns whether the file was changed.
func enableMod(id string) (bool, error) {
	dir := noitaSaveDir()
	if dir == "" {
		return false, fmt.Errorf("save folder unknown")
	}
	save := filepath.Join(dir, "save00")
	path := filepath.Join(save, "mod_config.xml")
	b, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		if err := os.MkdirAll(save, 0o755); err != nil {
			return false, err
		}
		content := "<Mods>\n" + modEntry(id) + "</Mods>\n"
		return true, os.WriteFile(path, []byte(content), 0o644)
	}
	if err != nil {
		return false, err
	}
	src := string(b)
	for _, loc := range modEntryRe.FindAllStringSubmatchIndex(src, -1) {
		name := src[loc[2]:loc[3]]
		if name != id {
			continue
		}
		tag := src[loc[0]:loc[1]]
		var newTag string
		if enabledAttrRe.MatchString(tag) {
			newTag = enabledAttrRe.ReplaceAllString(tag, `enabled="1"`)
		} else {
			newTag = strings.Replace(tag, "<Mod", `<Mod enabled="1"`, 1)
		}
		if newTag == tag {
			return false, nil
		}
		backup(path, b)
		out := src[:loc[0]] + newTag + src[loc[1]:]
		return true, os.WriteFile(path, []byte(out), 0o644)
	}
	i := strings.LastIndex(src, "</Mods>")
	if i < 0 {
		return false, fmt.Errorf("mod_config.xml has an unexpected format")
	}
	backup(path, b)
	out := src[:i] + modEntry(id) + src[i:]
	return true, os.WriteFile(path, []byte(out), 0o644)
}

func modEntry(id string) string {
	return fmt.Sprintf("  <Mod enabled=\"1\" name=\"%s\" settings_fold_open=\"0\" workshop_item_id=\"0\" >\n  </Mod>\n", id)
}

func backup(path string, b []byte) {
	os.WriteFile(path+".vroid-backup", b, 0o644)
}
