//go:build !vercel

package main

import "io/fs"

// Outside Vercel the SPA comes from WEB_DIR, or the API runs alone.
func embeddedWeb() fs.FS { return nil }
