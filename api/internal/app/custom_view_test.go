package app

import (
	"bytes"
	"html/template"
	"strings"
	"testing"
)

func testCustomInvite() *inviteData {
	return &inviteData{
		Slug: "demo", Title: "Rina & Dimas", EventType: "pernikahan", Status: "published",
		TemplateID: "11111111-1111-1111-1111-111111111111",
		Theme:      map[string]string{"primary": "#123456", "bg": "#FFFFFF", "text": "#111111", "accent": "#654321", "on_primary": "#FFFFFF", "font": "Lora", "style": ""},
		Assets:     templateAssets{HTML: `<h1>{{.Title}}</h1><p class="x">{{.C.Opening}}</p>`, CSS: `h1{color:red}`, JS: `window.x=1`},
		Shown:      map[string]bool{"opening": true},
		C:          content{Opening: "Assalamualaikum"},
		Features:   map[string]bool{"watermark_small": true},
	}
}

func TestCustomTemplateRendersShell(t *testing.T) {
	d := testCustomInvite()
	page, err := buildCustomPage(d)
	if err != nil {
		t.Fatalf("buildCustomPage: %v", err)
	}
	views, err := template.New("").Funcs(viewFuncs).ParseFS(viewsFS, "views/*.html")
	if err != nil {
		t.Fatalf("parse views: %v", err)
	}
	var buf bytes.Buffer
	if err := views.ExecuteTemplate(&buf, "custom.html", page); err != nil {
		t.Fatalf("execute custom.html: %v", err)
	}
	html := buf.String()
	for _, want := range []string{"<h1>Rina &amp; Dimas</h1>", "Assalamualaikum", "h1{color:red}", "window.x=1", "/static/invite.js", "Dibuat dengan", `data-template="11111111`} {
		if !strings.Contains(html, want) {
			t.Errorf("custom page missing %q", want)
		}
	}
	if !strings.Contains(html, "--p:#123456") {
		t.Errorf("theme variables missing from custom page")
	}
}

func TestCustomTemplateEscapesGuestData(t *testing.T) {
	d := testCustomInvite()
	d.Assets.HTML = `<p>{{.Title}}</p>`
	d.Title = `<script>alert(1)</script>`
	page, err := buildCustomPage(d)
	if err != nil {
		t.Fatalf("buildCustomPage: %v", err)
	}
	if strings.Contains(string(page.Body), "<script>alert(1)</script>") {
		t.Fatalf("guest-controlled title was not escaped: %s", page.Body)
	}
	if !strings.Contains(string(page.Body), "&lt;script&gt;alert(1)&lt;/script&gt;") {
		t.Fatalf("expected escaped title, got %s", page.Body)
	}
}

func TestCustomTemplateFallsBackWhenHTMLIsBroken(t *testing.T) {
	d := testCustomInvite()
	d.Assets.HTML = `<p>{{.Title</p>`
	if _, err := buildCustomPage(d); err == nil {
		t.Fatal("broken template HTML must fail to build")
	}
}

func TestSectionShownDefaultsToVisible(t *testing.T) {
	m := sectionShown(content{})
	if !(m["gallery"] || len(m) == 0) {
		t.Fatalf("empty sections should not hide keys: %v", m)
	}
}
