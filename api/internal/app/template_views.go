package app

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"html/template"
	"io/fs"
	"log/slog"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// The styled templates ship as separate HTML/CSS/JS views. They are embedded so a
// fresh install gets a polished design, then seeded once into template_assets so admins can
// edit them from the panel. Seeding is keyed by template name and recorded in
// template_view_seeds, so clearing an asset in the panel is permanent until an admin
// restores it by hand.
//
//go:embed views/templates
var templateViewsFS embed.FS

var templateViewNames = map[string]string{
	"parang-emas":      "Parang Emas",
	"sage-botani":      "Sage Botani",
	"mihrab-zamrud":    "Mihrab Zamrud",
	"groovy-70":        "Groovy 70",
	"sampul-editorial": "Sampul Editorial",
	"ceria":            "Ceria",
	"senja-malam":      "Senja Malam",
	"toga":             "Toga",
	"hening-putih":     "Hening Putih",
	"taman-merak":      "Taman Merak",
	"kelir-kencana":    "Kelir Kencana",
	"gapura-kamboja":   "Gapura Kamboja",
	"songket-gadang":   "Songket Gadang",
}

type templateView struct {
	Dir  string
	Name string
	HTML string
	CSS  string
	JS   string
}

func loadTemplateViewDir(dir string) (templateView, error) {
	name, ok := templateViewNames[dir]
	if !ok {
		return templateView{}, fmt.Errorf("template view %q has no seed name", dir)
	}
	body, err := fs.ReadFile(templateViewsFS, "views/templates/"+dir+"/body.html")
	if err != nil {
		return templateView{}, err
	}
	v := templateView{Dir: dir, Name: name, HTML: string(body)}
	if b, err := fs.ReadFile(templateViewsFS, "views/templates/"+dir+"/style.css"); err == nil {
		v.CSS = string(b)
	}
	if b, err := fs.ReadFile(templateViewsFS, "views/templates/"+dir+"/script.js"); err == nil {
		v.JS = string(b)
	}
	return v, nil
}

func loadTemplateViews() ([]templateView, error) {
	entries, err := fs.ReadDir(templateViewsFS, "views/templates")
	if err != nil {
		return nil, err
	}
	views := make([]templateView, 0, len(entries))
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		v, err := loadTemplateViewDir(e.Name())
		if err != nil {
			return nil, err
		}
		views = append(views, v)
	}
	return views, nil
}

// validateTemplateView is the gate every built-in view must pass: size limits, a body-only
// fragment, a template that parses with the invitation helpers, and the runtime hooks the
// shared JS binds to.
func validateTemplateView(v templateView) error {
	for _, f := range []struct{ name, body string }{{"html", v.HTML}, {"css", v.CSS}, {"js", v.JS}} {
		if len(f.body) > maxTemplateAssetBytes {
			return fmt.Errorf("%s is %d bytes, over %d", f.name, len(f.body), maxTemplateAssetBytes)
		}
	}
	if strings.TrimSpace(v.HTML) == "" {
		return errors.New("body.html is empty")
	}
	if documentTagRe.MatchString(v.HTML) {
		return errors.New("body.html must not contain a document tag (html/head/body/doctype)")
	}
	if _, err := template.New("check").Funcs(viewFuncs).Parse(v.HTML); err != nil {
		return fmt.Errorf("body.html does not parse: %w", err)
	}
	for _, hook := range []string{`id="cover"`, `id="open"`, `id="rsvp-form"`, `id="wish-form"`, `name="att"`} {
		if !strings.Contains(v.HTML, hook) {
			return fmt.Errorf("body.html is missing the runtime hook %s", hook)
		}
	}
	return nil
}

// EnsureTemplateViews seeds the embedded views once per template. An existing asset row
// (an admin edit) always wins; a seed marker is written even then so the decision is stable.
func EnsureTemplateViews(ctx context.Context, db *pgxpool.Pool) error {
	views, err := loadTemplateViews()
	if err != nil {
		return err
	}
	for _, v := range views {
		if err := validateTemplateView(v); err != nil {
			return fmt.Errorf("template view %s (%s): %w", v.Dir, v.Name, err)
		}
		var seeded bool
		if err := db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM template_view_seeds WHERE template_name=$1)`, v.Name).Scan(&seeded); err != nil {
			return err
		}
		if seeded {
			continue
		}
		var id string
		err := db.QueryRow(ctx, `SELECT id FROM templates WHERE name=$1 ORDER BY created_at LIMIT 1`, v.Name).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			continue // template not installed on this instance; try again on a later boot
		}
		if err != nil {
			return err
		}
		tx, err := db.Begin(ctx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO template_assets (template_id, html, css, js) VALUES ($1,$2,$3,$4)
			ON CONFLICT (template_id) DO NOTHING`, id, v.HTML, v.CSS, v.JS); err != nil {
			_ = tx.Rollback(ctx)
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO template_view_seeds (template_name) VALUES ($1) ON CONFLICT DO NOTHING`, v.Name); err != nil {
			_ = tx.Rollback(ctx)
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		slog.Info("template view seeded", "template", v.Name, "dir", v.Dir)
	}
	return nil
}
