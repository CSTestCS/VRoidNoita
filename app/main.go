// VRoidNoita.exe - converts a VRoid/VRM avatar into a Noita mod and installs it.
//
// The converter UI (three.js + three-vrm) runs in a browser window opened by this program,
// because rendering the avatar needs WebGL. This program serves that UI on 127.0.0.1,
// finds the Steam copy of Noita, writes the mod into Noita's mods folder and enables it.
package main

import (
	"embed"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"sync"
	"time"
)

const appVersion = "1.0.0"

//go:embed all:embed/web
var webFS embed.FS

//go:embed all:embed/mod
var modFS embed.FS

type options struct {
	port      int
	noBrowser bool
	noitaPath string
	saveDir   string
	idleExit  time.Duration
}

var opts options

func main() {
	flag.IntVar(&opts.port, "port", 0, "port for the local UI server (0 = random)")
	flag.BoolVar(&opts.noBrowser, "no-browser", false, "do not open a browser window")
	flag.StringVar(&opts.noitaPath, "noita", "", "Noita install folder (skips auto detection)")
	flag.StringVar(&opts.saveDir, "save-dir", "", "Noita save folder that holds save00 (for testing)")
	flag.DurationVar(&opts.idleExit, "idle-exit", 0, "with --no-browser: quit after this long without page activity (testing)")
	flag.Parse()

	fmt.Println("==============================================")
	fmt.Println(" VRoid Noita Converter", appVersion)
	fmt.Println("==============================================")

	web, err := fs.Sub(webFS, "embed/web")
	if err != nil {
		log.Fatal(err)
	}

	mux := http.NewServeMux()
	mux.Handle("/", noCache(http.FileServer(http.FS(web))))
	registerAPI(mux)
	handler := recoverPanics(mux)

	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", opts.port))
	if err != nil {
		fatal("Could not start the local server: %v", err)
	}
	url := fmt.Sprintf("http://%s/", ln.Addr().String())
	fmt.Println("Converter UI:", url)

	go func() {
		if err := http.Serve(ln, handler); err != nil {
			fatal("server error: %v", err)
		}
	}()

	if opts.noBrowser {
		fmt.Println("Running without a browser window (--no-browser). Press Ctrl+C to quit.")
		if opts.idleExit > 0 {
			waitForIdle(opts.idleExit)
			fmt.Println("No page activity, exiting.")
			return
		}
		select {}
	}

	proc, err := openAppWindow(url)
	if err != nil {
		fmt.Println("Could not open a browser window automatically:", err)
		fmt.Println("Open this address in Microsoft Edge or Google Chrome:", url)
	}
	if proc != nil {
		fmt.Println("The converter window is open. This console closes when you close that window.")
		proc.Wait()
		// Edge/Chrome can hand the window to another process; keep serving while the page still pings us.
		waitForIdle(3 * time.Minute)
		return
	}
	fmt.Println("Keep this window open while you use the converter. It closes itself a few minutes after the page is closed.")
	waitForIdle(3 * time.Minute)
}

var (
	pingMu   sync.Mutex
	lastPing = time.Now()
)

func touchPing() {
	pingMu.Lock()
	lastPing = time.Now()
	pingMu.Unlock()
}

func waitForIdle(timeout time.Duration) {
	for {
		time.Sleep(2 * time.Second)
		pingMu.Lock()
		idle := time.Since(lastPing)
		pingMu.Unlock()
		if idle > timeout && !installBusy() {
			return
		}
	}
}

// recoverPanics turns an unexpected crash in a request into a readable JSON error.
func recoverPanics(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if err := recover(); err != nil {
				fmt.Printf("ERROR while handling %s: %v\n", r.URL.Path, err)
				writeJSON(w, 500, map[string]any{"ok": false, "error": fmt.Sprintf("internal error: %v", err)})
			}
		}()
		touchPing()
		h.ServeHTTP(w, r)
	})
}

func noCache(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		h.ServeHTTP(w, r)
	})
}

func fatal(format string, a ...any) {
	fmt.Printf("ERROR: "+format+"\n", a...)
	fmt.Println("Press Enter to close.")
	fmt.Scanln()
	os.Exit(1)
}
