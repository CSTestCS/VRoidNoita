//go:build !windows

package main

import (
	"errors"
	"os"
	"os/exec"
	"strings"
)

func steamRootsFromRegistry() []string { return nil }

func noitaRunning() bool {
	out, err := exec.Command("pgrep", "-if", "noita.exe").Output()
	return err == nil && strings.TrimSpace(string(out)) != ""
}

func openAppWindow(url string) (*os.Process, error) {
	for _, b := range []string{"microsoft-edge", "google-chrome", "chromium", "chromium-browser"} {
		if p, err := exec.LookPath(b); err == nil {
			cmd := exec.Command(p, "--app="+url)
			if err := cmd.Start(); err == nil {
				return nil, nil // these usually hand off to an existing instance, so rely on page pings
			}
		}
	}
	if err := exec.Command("xdg-open", url).Start(); err != nil {
		return nil, err
	}
	return nil, nil
}

func pickFolder(title string) (string, error) {
	if p, err := exec.LookPath("zenity"); err == nil {
		out, err := exec.Command(p, "--file-selection", "--directory", "--title="+title).Output()
		if err != nil {
			return "", nil
		}
		return strings.TrimSpace(string(out)), nil
	}
	return "", errors.New("no folder dialog available, type the path instead")
}
