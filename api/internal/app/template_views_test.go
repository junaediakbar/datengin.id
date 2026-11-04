package app

import (
	"bytes"
	"context"
	"html/template"
	"os"
	"path"
	"testing"
	"time"
)

// Every embedded built-in view must pass the same gate the admin endpoint applies, so a
// broken seed can never take a demo or guest page down.
func TestTemplateViewsBuiltIn(t *testing.T) {
	views, err := loadTemplateViews()
	if err != nil {
		t.Fatalf("load views: %v", err)
	}
	if len(views) != len(templateViewNames) {
		t.Fatalf("found %d embedded views, want %d", len(views), len(templateViewNames))
	}
	for _, v := range views {
		if err := validateTemplateView(v); err != nil {
			t.Errorf("%s (%s): %v", v.Dir, v.Name, err)
		}
	}
}

// TPL_DIR lets a single view be checked while it is being authored:
//
//	TPL_DIR=views/templates/groovy-70 go test ./internal/app -run TestTemplateViewDir
func TestTemplateViewDir(t *testing.T) {
	dir := os.Getenv("TPL_DIR")
	if dir == "" {
		t.Skip("TPL_DIR not set")
	}
	v, err := loadTemplateViewDir(path.Base(dir))
	if err != nil {
		t.Fatal(err)
	}
	if err := validateTemplateView(v); err != nil {
		t.Fatal(err)
	}
}

func TestEnsureTemplateViewsSeedsOnce(t *testing.T) {
	e := setup(t)
	ctx := context.Background()
	if err := EnsureTemplateViews(ctx, e.db); err != nil {
		t.Fatalf("seed: %v", err)
	}
	var seeded int
	if err := e.db.QueryRow(ctx, `SELECT count(*) FROM template_assets a JOIN templates t ON t.id=a.template_id
		WHERE t.name = ANY($1)`, []string{"Parang Emas", "Sage Botani", "Mihrab Zamrud", "Groovy 70", "Sampul Editorial", "Ceria", "Senja Malam", "Toga", "Hening Putih", "Taman Merak", "Kelir Kencana", "Gapura Kamboja", "Songket Gadang"}).Scan(&seeded); err != nil {
		t.Fatal(err)
	}
	if seeded != len(templateViewNames) {
		t.Fatalf("seeded %d assets, want %d", seeded, len(templateViewNames))
	}

	// An admin edit always wins over the seed.
	var groovyID string
	if err := e.db.QueryRow(ctx, `SELECT id FROM templates WHERE name='Groovy 70'`).Scan(&groovyID); err != nil {
		t.Fatal(err)
	}
	if _, err := e.db.Exec(ctx, `UPDATE template_assets SET html='<p>admin edit</p>' WHERE template_id=$1`, groovyID); err != nil {
		t.Fatal(err)
	}
	if err := EnsureTemplateViews(ctx, e.db); err != nil {
		t.Fatalf("second seed: %v", err)
	}
	var html string
	if err := e.db.QueryRow(ctx, `SELECT html FROM template_assets WHERE template_id=$1`, groovyID).Scan(&html); err != nil {
		t.Fatal(err)
	}
	if html != "<p>admin edit</p>" {
		t.Fatalf("seed overwrote an admin edit: %q", html)
	}

	// Clearing is permanent: the marker stops the seed from bringing it back on restart.
	if _, err := e.db.Exec(ctx, `DELETE FROM template_assets WHERE template_id=$1`, groovyID); err != nil {
		t.Fatal(err)
	}
	if err := EnsureTemplateViews(ctx, e.db); err != nil {
		t.Fatalf("third seed: %v", err)
	}
	var rows int
	if err := e.db.QueryRow(ctx, `SELECT count(*) FROM template_assets WHERE template_id=$1`, groovyID).Scan(&rows); err != nil {
		t.Fatal(err)
	}
	if rows != 0 {
		t.Fatalf("cleared assets came back after reseed")
	}
}

// Every built-in view must also execute against a realistic view model, not only parse.
// This catches missing sub-templates, nil assumptions, and guest-state branch errors that
// a demo page (always "pending") never exercises.
func TestTemplateViewsExecuteWithGuestData(t *testing.T) {
	views, err := loadTemplateViews()
	if err != nil {
		t.Fatal(err)
	}
	start := time.Date(2027, 1, 3, 14, 0, 0, 0, time.FixedZone("WIB", 7*3600))
	sample := func() *inviteData {
		return &inviteData{
			Slug: "demo-tamu", Title: "Raka & Sinta", EventType: "pernikahan", Status: "published",
			TemplateID: "11111111-1111-1111-1111-111111111111",
			Theme:      map[string]string{"primary": "#B9351C", "bg": "#F3B53F", "text": "#3A1C0B", "accent": "#B9351C", "on_primary": "#FFFFFF", "font": "Shrikhand", "style": "retro"},
			Shown:      map[string]bool{"opening": true, "hosts": true, "sessions": true, "story": true, "gallery": true, "rsvp": true, "gift": true, "wishes": true, "closing": true},
			C: content{
				Hosts:   map[string]string{"name1": "Raka", "parents1": "Putra dari Bapak A", "name2": "Sinta", "parents2": "Putri dari Bapak B"},
				Opening: "Dengan penuh syukur.", Closing: "Sampai jumpa.",
				Cover: "/uploads/cover.jpg", Gallery: []string{"/uploads/a.jpg", "/uploads/b.jpg"}, Music: "/uploads/music.mp3",
				Story:          []struct{ Title, Text string }{{"Pertemuan", "Kami bertemu."}},
				PublicPaxLimit: 2,
			},
			Sessions: []sessionView{
				{ID: "s1", Code: "akad", Name: "Akad", Venue: "Masjid", Address: "Jl. A", MapURL: "https://maps.example", StartsAt: start, EndsAt: start.Add(2 * time.Hour)},
				{ID: "s2", Code: "resepsi", Name: "Resepsi", Venue: "Gedung", Address: "Jl. B", StartsAt: start.Add(4 * time.Hour), EndsAt: start.Add(7 * time.Hour)},
			},
			Guest:    &guestView{ID: "g1", Name: "Bapak Tamu", Token: "tok", RSVP: "yes", RSVPPax: 2, PaxLimit: 2, Table: "A1", SessionIDs: []string{"s1"}},
			Wishes:   []wishView{{Name: "Sinta", Message: "Selamat", At: start}},
			Gift:     &giftInfo{Accounts: []struct{ Bank, Number, Holder string }{{"BCA", "123", "Raka"}}, QrisURL: "/uploads/qris.png"},
			Features: map[string]bool{"gift": true, "watermark_small": true},
			RSVPOpen: true, FirstStart: start,
		}
	}
	for _, v := range views {
		tmpl, err := template.New("check").Funcs(viewFuncs).Parse(v.HTML)
		if err != nil {
			t.Errorf("%s parse: %v", v.Dir, err)
			continue
		}
		for _, state := range []string{"guest-yes", "guest-no", "public", "demo"} {
			d := sample()
			switch state {
			case "guest-no":
				d.Guest.RSVP = "no"
			case "public":
				d.Guest = nil
			case "demo":
				d.Demo, d.RSVPOpen = true, false
				d.Guest = &guestView{Name: "Tamu Demo", RSVP: "pending", PaxLimit: 2}
			}
			var buf bytes.Buffer
			if err := tmpl.Execute(&buf, d); err != nil {
				t.Errorf("%s %s: %v", v.Dir, state, err)
			}
		}
	}
}
