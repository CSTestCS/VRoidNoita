//go:build windows

package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"

	"golang.org/x/sys/windows/registry"
)

func steamRootsFromRegistry() []string {
	var roots []string
	keys := []struct {
		root registry.Key
		path string
		name string
	}{
		{registry.CURRENT_USER, `Software\Valve\Steam`, "SteamPath"},
		{registry.LOCAL_MACHINE, `SOFTWARE\WOW6432Node\Valve\Steam`, "InstallPath"},
		{registry.LOCAL_MACHINE, `SOFTWARE\Valve\Steam`, "InstallPath"},
	}
	for _, k := range keys {
		key, err := registry.OpenKey(k.root, k.path, registry.QUERY_VALUE)
		if err != nil {
			continue
		}
		v, _, err := key.GetStringValue(k.name)
		key.Close()
		if err == nil && v != "" {
			roots = append(roots, filepath.Clean(strings.ReplaceAll(v, "/", `\`)))
		}
	}
	// Noita's own uninstall entry, if present
	if key, err := registry.OpenKey(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Steam App 881100`, registry.QUERY_VALUE|registry.WOW64_64KEY); err == nil {
		if v, _, err := key.GetStringValue("InstallLocation"); err == nil && v != "" {
			// returned as a fake root: steamLibraries(root) also checks root/steamapps/common/Noita, so add the parent chain
			roots = append(roots, filepath.Dir(filepath.Dir(filepath.Dir(v))))
		}
		key.Close()
	}
	return roots
}

func hidden(cmd *exec.Cmd) *exec.Cmd {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
	return cmd
}

func noitaRunning() bool {
	out, err := hidden(exec.Command("tasklist", "/FI", "IMAGENAME eq noita.exe", "/NH")).Output()
	if err != nil {
		return false
	}
	return strings.Contains(strings.ToLower(string(out)), "noita.exe")
}

func browserCandidates() []string {
	var list []string
	for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
		base := os.Getenv(env)
		if base == "" {
			continue
		}
		list = append(list,
			filepath.Join(base, "Microsoft", "Edge", "Application", "msedge.exe"),
			filepath.Join(base, "Google", "Chrome", "Application", "chrome.exe"),
			filepath.Join(base, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
		)
	}
	return list
}

// openAppWindow opens the UI in an Edge/Chrome "app" window (no tabs or address bar) with its own
// profile, so the returned process lives exactly as long as the window.
func openAppWindow(url string) (*os.Process, error) {
	profile := filepath.Join(os.Getenv("LOCALAPPDATA"), "VRoidNoita", "browser-profile")
	os.MkdirAll(profile, 0o755)
	for _, exe := range browserCandidates() {
		if _, err := os.Stat(exe); err != nil {
			continue
		}
		cmd := exec.Command(exe,
			"--app="+url,
			"--user-data-dir="+profile,
			"--window-size=1400,900",
			"--no-first-run",
			"--no-default-browser-check",
			"--disable-features=Translate",
			"--ignore-gpu-blocklist",
		)
		if err := cmd.Start(); err == nil {
			return cmd.Process, nil
		}
	}
	// fall back to the default browser
	if err := hidden(exec.Command("rundll32", "url.dll,FileProtocolHandler", url)).Start(); err != nil {
		return nil, err
	}
	return nil, nil
}

func pickFolder(title string) (string, error) {
	script := `Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form -Property @{TopMost = $true; ShowInTaskbar = $false}
$f = New-Object System.Windows.Forms.FolderBrowserDialog
$f.Description = '` + strings.ReplaceAll(title, "'", "''") + `'
$f.ShowNewFolderButton = $false
if ($f.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($f.SelectedPath) }`
	out, err := hidden(exec.Command("powershell", "-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-Command", script)).Output()
	if err != nil {
		return "", fmt.Errorf("folder dialog failed: %v", err)
	}
	return strings.TrimSpace(string(out)), nil
}
