package app

import (
	"html/template"
	"testing"
)

// The embedded views are parsed on every start; a syntax error here would take the
// whole service down, so keep a fast, database-free gate for it.
func TestViewsParse(t *testing.T) {
	if _, err := template.New("").Funcs(viewFuncs).ParseFS(viewsFS, "views/*.html"); err != nil {
		t.Fatalf("parse views: %v", err)
	}
}

func TestInviteRuntimeEmbedded(t *testing.T) {
	if len(inviteJS) == 0 {
		t.Fatal("views/invite.js is empty")
	}
}
