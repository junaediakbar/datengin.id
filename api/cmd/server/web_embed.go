//go:build vercel

package main

import (
	"embed"
	"io/fs"
)

// The Vercel build copies web/dist here (see vercel.json); a Vercel function
// ships only the binary, so the SPA has to live inside it.
//
//go:embed all:webdist
var webdist embed.FS

func embeddedWeb() fs.FS {
	sub, err := fs.Sub(webdist, "webdist")
	if err != nil {
		panic(err) // fs.Sub fails only on an invalid literal path
	}
	return sub
}
