package app

// Integration tests against a real Postgres. Run with:
//   TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/test?sslmode=disable go test ./...

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pquerna/otp/totp"

	"datengin.id/api/migrations"
)

type env struct {
	t   *testing.T
	srv *httptest.Server
	db  *pgxpool.Pool
	app *App
}

func setup(t *testing.T) *env {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	var up []byte
	for _, name := range []string{"0001_init.up.sql", "0002_styled_templates.up.sql", "0003_template_assets.up.sql", "0004_template_view_seeds.up.sql", "0005_concept_previews.up.sql", "0006_taman_merak.up.sql", "0007_kelir_kencana.up.sql", "0008_gapura_kamboja.up.sql", "0009_songket_gadang.up.sql"} {
		b, err := migrations.FS.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		up = append(append(up, b...), '\n')
	}
	conn, err := db.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Conn().PgConn().Exec(ctx, "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"+string(up)).ReadAll(); err != nil {
		t.Fatal(err)
	}
	conn.Release()
	if err := EnsureAdmin(ctx, db, "admin@test.id", "admin-password-123"); err != nil {
		t.Fatal(err)
	}
	a, err := New(db, Config{Secret: strings.Repeat("s", 40), BaseURL: "http://x", UploadDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(a.Router())
	t.Cleanup(srv.Close)
	return &env{t: t, srv: srv, db: db, app: a}
}

type client struct {
	e *env
	h *http.Client
}

func (e *env) client() *client {
	jar, _ := cookiejar.New(nil)
	return &client{e: e, h: &http.Client{Jar: jar, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

func (c *client) do(method, path string, body any, headers ...string) (int, map[string]any, string) {
	c.e.t.Helper()
	var r io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		r = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, c.e.srv.URL+path, r)
	req.Header.Set("Content-Type", "application/json")
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	res, err := c.h.Do(req)
	if err != nil {
		c.e.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	var m map[string]any
	_ = json.Unmarshal(raw, &m)
	return res.StatusCode, m, string(raw)
}

func (c *client) must(want int, method, path string, body any) map[string]any {
	c.e.t.Helper()
	code, m, raw := c.do(method, path, body)
	if code != want {
		c.e.t.Fatalf("%s %s: got %d want %d: %s", method, path, code, want, raw)
	}
	return m
}

func (e *env) user(email string) *client {
	c := e.client()
	c.must(201, "POST", "/v1/auth/register", map[string]any{"email": email, "password": "password123", "name": "User " + email})
	return c
}

func (c *client) space(slug string) string {
	m := c.must(201, "POST", "/v1/spaces", map[string]any{"event_type": "pernikahan", "title": "Acara " + slug, "slug": slug,
		"hosts": map[string]string{"name1": "A", "name2": "B"}})
	return m["id"].(string)
}

func (e *env) admin() *client {
	c := e.client()
	creds := map[string]any{"email": "admin@test.id", "password": "admin-password-123"}
	var secret *string
	if err := e.db.QueryRow(context.Background(), `SELECT totp_secret FROM admins WHERE email='admin@test.id'`).Scan(&secret); err != nil {
		e.t.Fatal(err)
	}
	if secret == nil { // first login: enrollment hands out the secret
		s := c.must(202, "POST", "/v1/admin/auth/login", creds)["secret"].(string)
		secret = &s
	}
	code, err := totp.GenerateCode(*secret, time.Now())
	if err != nil {
		e.t.Fatal(err)
	}
	creds["code"] = code
	c.must(200, "POST", "/v1/admin/auth/login", creds)
	return c
}

// buy runs the real purchase flow: client orders, admin confirms manually.
func (e *env) buy(owner *client, spaceID, pkg string) {
	o := owner.must(201, "POST", "/v1/spaces/"+spaceID+"/orders", map[string]any{"package_code": pkg})
	e.admin().must(204, "POST", "/v1/admin/orders/"+o["id"].(string)+"/confirm", map[string]any{"method": "transfer", "ref": "t"})
}

func (e *env) guestToken(guestID string) string {
	var tok string
	if err := e.db.QueryRow(context.Background(), `SELECT token FROM guests WHERE id=$1`, guestID).Scan(&tok); err != nil {
		e.t.Fatal(err)
	}
	return tok
}

func TestTenantIsolation(t *testing.T) {
	e := setup(t)
	a, b := e.user("a@x.id"), e.user("b@x.id")
	sid := a.space("acara-a")
	g := a.must(201, "POST", "/v1/spaces/"+sid+"/guests", map[string]any{"name": "Tamu", "pax_limit": 1})

	for _, r := range []struct{ m, p string }{
		{"GET", ""}, {"GET", "/guests"}, {"GET", "/report"}, {"GET", "/wishes"}, {"GET", "/guests.xlsx"},
		{"PUT", "/settings"}, {"POST", "/publish"}, {"DELETE", "/guests/" + g["id"].(string)},
	} {
		if code, _, _ := b.do(r.m, "/v1/spaces/"+sid+r.p, map[string]any{"title": "hack"}); code != 404 {
			t.Errorf("user B %s %s: got %d, want 404", r.m, r.p, code)
		}
	}
	if code, _, _ := e.client().do("GET", "/v1/spaces/"+sid, nil); code != 401 {
		t.Errorf("anonymous: got %d, want 401", code)
	}
	// B's own listing never shows A's space.
	_, _, raw := b.do("GET", "/v1/spaces", nil)
	if strings.Contains(raw, sid) {
		t.Error("user B can list user A's space")
	}
}

func TestCoadminLimitsAndNoPayments(t *testing.T) {
	e := setup(t)
	owner := e.user("owner@x.id")
	sid := owner.space("acara-co")
	if code, _, _ := owner.do("POST", "/v1/spaces/"+sid+"/invites", nil); code != 402 {
		t.Fatalf("free trial invite: got %d, want 402", code)
	}
	e.buy(owner, sid, "akrab")

	var co []*client
	for i, email := range []string{"c1@x.id", "c2@x.id", "c3@x.id"} {
		code, m, _ := owner.do("POST", "/v1/spaces/"+sid+"/invites", nil)
		if i == 2 {
			if code != 409 {
				t.Fatalf("third invite: got %d, want 409", code)
			}
			break
		}
		c := e.user(email)
		tok := m["link"].(string)[strings.LastIndex(m["link"].(string), "/")+1:]
		c.must(200, "POST", "/v1/join/"+tok, nil)
		co = append(co, c)
	}
	c1 := co[0]
	c1.must(200, "GET", "/v1/spaces/"+sid+"/guests", nil)
	c1.must(201, "POST", "/v1/spaces/"+sid+"/guests", map[string]any{"name": "Tamu co", "pax_limit": 1})
	for _, p := range []string{"/orders", "/gift"} {
		if code, _, _ := c1.do("GET", "/v1/spaces/"+sid+p, nil); code != 403 {
			t.Errorf("co-admin GET %s: got %d, want 403", p, code)
		}
	}
	if code, _, _ := c1.do("POST", "/v1/spaces/"+sid+"/orders", map[string]any{"package_code": "hadir"}); code != 403 {
		t.Errorf("co-admin order: got %d, want 403", code)
	}
}

func TestRSVPPaxLimit(t *testing.T) {
	e := setup(t)
	owner := e.user("o@x.id")
	sid := owner.space("acara-rsvp")
	e.buy(owner, sid, "akrab")
	owner.must(201, "POST", "/v1/spaces/"+sid+"/sessions", map[string]any{"name": "Resepsi",
		"starts_at": time.Now().Add(48 * time.Hour), "ends_at": time.Now().Add(50 * time.Hour), "capacity": 3})
	owner.must(204, "POST", "/v1/spaces/"+sid+"/publish", nil)
	g1 := owner.must(201, "POST", "/v1/spaces/"+sid+"/guests", map[string]any{"name": "Satu", "pax_limit": 2})
	g2 := owner.must(201, "POST", "/v1/spaces/"+sid+"/guests", map[string]any{"name": "Dua", "pax_limit": 2})
	guest := e.client()
	t1, t2 := e.guestToken(g1["id"].(string)), e.guestToken(g2["id"].(string))

	if code, _, _ := guest.do("POST", "/v1/invite/"+t1+"/rsvp", map[string]any{"attending": true, "pax": 3}); code != 400 {
		t.Errorf("pax over limit: got %d, want 400", code)
	}
	guest.must(204, "POST", "/v1/invite/"+t1+"/rsvp", map[string]any{"attending": true, "pax": 2})
	// Session capacity 3: 2 taken, so 2 more must be refused, 1 accepted.
	if code, _, _ := guest.do("POST", "/v1/invite/"+t2+"/rsvp", map[string]any{"attending": true, "pax": 2}); code != 400 {
		t.Errorf("session over capacity: got %d, want 400", code)
	}
	guest.must(204, "POST", "/v1/invite/"+t2+"/rsvp", map[string]any{"attending": true, "pax": 1})
}

func TestSlugRules(t *testing.T) {
	e := setup(t)
	a, b := e.user("a@x.id"), e.user("b@x.id")
	sid := a.space("nama-acara")
	if code, _, _ := b.do("POST", "/v1/spaces", map[string]any{"event_type": "aqiqah", "title": "Acara X", "slug": "nama-acara"}); code != 409 {
		t.Errorf("duplicate slug: got %d, want 409", code)
	}
	if code, _, _ := b.do("POST", "/v1/spaces", map[string]any{"event_type": "aqiqah", "title": "Acara X", "slug": "Bad Slug!"}); code != 400 {
		t.Errorf("invalid slug: got %d, want 400", code)
	}
	g := a.must(201, "POST", "/v1/spaces/"+sid+"/guests", map[string]any{"name": "T", "pax_limit": 1})
	a.must(204, "POST", "/v1/spaces/"+sid+"/guests/"+g["id"].(string)+"/sent", nil)
	if code, _, _ := a.do("PUT", "/v1/spaces/"+sid+"/slug", map[string]any{"slug": "nama-baru"}); code != 409 {
		t.Errorf("slug change after send: got %d, want 409", code)
	}
}

func TestSlugChangeOnlyOnce(t *testing.T) {
	e := setup(t)
	a := e.user("a@x.id")
	sid := a.space("satu-kali")
	a.must(204, "PUT", "/v1/spaces/"+sid+"/slug", map[string]any{"slug": "dua-kali"})
	if code, _, _ := a.do("PUT", "/v1/spaces/"+sid+"/slug", map[string]any{"slug": "tiga-kali"}); code != 409 {
		t.Errorf("second slug change: got %d, want 409", code)
	}
}

func TestGuestTokenUnguessable(t *testing.T) {
	e := setup(t)
	a := e.user("a@x.id")
	sid := a.space("token-test")
	g := a.must(201, "POST", "/v1/spaces/"+sid+"/guests", map[string]any{"name": "T", "pax_limit": 1})
	tok := e.guestToken(g["id"].(string))
	if len(tok) < 22 { // 16 random bytes, base64url
		t.Errorf("token too short: %q", tok)
	}
	if code, _, _ := e.client().do("POST", "/v1/invite/"+randToken(16)+"/rsvp", map[string]any{"attending": false}); code != 404 {
		t.Errorf("random token: got %d, want 404", code)
	}
}

func TestOrderKeepsPackageSnapshot(t *testing.T) {
	e := setup(t)
	owner := e.user("o@x.id")
	sid := owner.space("snapshot")
	o := owner.must(201, "POST", "/v1/spaces/"+sid+"/orders", map[string]any{"package_code": "hadir"})
	if o["total"].(float64) != 399000 {
		t.Fatalf("total = %v", o["total"])
	}
	adm := e.admin()
	var pkgID string
	if err := e.db.QueryRow(context.Background(), `SELECT id FROM packages WHERE code='hadir'`).Scan(&pkgID); err != nil {
		t.Fatal(err)
	}
	adm.must(200, "PUT", "/v1/admin/packages/"+pkgID, map[string]any{"code": "hadir", "name": "Hadir", "price": 999000,
		"active_days": 30, "wa_quota": 0, "features": map[string]any{}, "status": "active", "sort": 2})
	adm.must(204, "POST", "/v1/admin/orders/"+o["id"].(string)+"/confirm", map[string]any{"method": "transfer"})
	var total, spacePrice int64
	var checkin bool
	if err := e.db.QueryRow(context.Background(), `SELECT o.total, (s.package->>'price')::bigint, (s.package->'features'->>'checkin')::bool
		FROM orders o JOIN spaces s ON s.id=o.space_id WHERE o.id=$1`, o["id"]).Scan(&total, &spacePrice, &checkin); err != nil {
		t.Fatal(err)
	}
	if total != 399000 || spacePrice != 399000 || !checkin {
		t.Errorf("snapshot changed: total=%d spacePrice=%d checkin=%v", total, spacePrice, checkin)
	}
	// Confirming twice is a conflict, not a second activation.
	if code, _, _ := adm.do("POST", "/v1/admin/orders/"+o["id"].(string)+"/confirm", map[string]any{"method": "transfer"}); code != 409 {
		t.Errorf("double confirm: got %d, want 409", code)
	}
}

func TestAuditLogAppendOnly(t *testing.T) {
	e := setup(t)
	e.admin() // writes admin.login
	ctx := context.Background()
	for _, q := range []string{`UPDATE audit_logs SET action='x'`, `DELETE FROM audit_logs`} {
		if _, err := e.db.Exec(ctx, q); err == nil || !strings.Contains(err.Error(), "append-only") {
			t.Errorf("%s: expected append-only error, got %v", q, err)
		}
	}
}

func TestAdminRequires2FA(t *testing.T) {
	e := setup(t)
	c := e.client()
	code, m, _ := c.do("POST", "/v1/admin/auth/login", map[string]any{"email": "admin@test.id", "password": "admin-password-123"})
	if code != 202 || m["enroll"] != true {
		t.Fatalf("first login without code: got %d %v", code, m)
	}
	if code, _, _ := c.do("GET", "/v1/admin/dashboard", nil); code != 401 {
		t.Errorf("dashboard before 2FA: got %d, want 401", code)
	}
	c.must(401, "POST", "/v1/admin/auth/login", map[string]any{"email": "admin@test.id", "password": "admin-password-123", "code": "000000"})
	e.admin().must(200, "GET", "/v1/admin/dashboard", nil)
	// Once enrolled, a password alone is rejected.
	if code, _, _ := e.client().do("POST", "/v1/admin/auth/login", map[string]any{"email": "admin@test.id", "password": "admin-password-123"}); code != 401 {
		t.Errorf("enrolled admin without code: got %d, want 401", code)
	}
}

func TestHiddenWishNotShown(t *testing.T) {
	e := setup(t)
	owner := e.user("o@x.id")
	sid := owner.space("ucapan")
	e.buy(owner, sid, "akrab")
	owner.must(204, "POST", "/v1/spaces/"+sid+"/publish", nil)
	guest := e.client()
	guest.must(204, "POST", "/v1/u/ucapan/wish", map[string]any{"name": "Spammer", "message": "BELI-OBAT-MURAH"})
	guest.must(204, "POST", "/v1/u/ucapan/wish", map[string]any{"name": "Sinta", "message": "Selamat berbahagia"})
	var wid string
	if err := e.db.QueryRow(context.Background(), `SELECT id FROM wishes WHERE message LIKE 'BELI%'`).Scan(&wid); err != nil {
		t.Fatal(err)
	}
	owner.must(204, "PUT", "/v1/spaces/"+sid+"/wishes/"+wid, map[string]any{"hidden": true})
	_, _, html := guest.do("GET", "/u/ucapan", nil)
	if strings.Contains(html, "BELI-OBAT-MURAH") || !strings.Contains(html, "Selamat berbahagia") {
		t.Error("hidden wish visible or visible wish missing")
	}
	if !strings.Contains(html, `property="og:title" content="Acara ucapan"`) {
		t.Error("guest view lacks server-rendered og:title")
	}
}

func TestCheckinSyncIdempotentAndPractice(t *testing.T) {
	e := setup(t)
	owner := e.user("o@x.id")
	sid := owner.space("checkin")
	e.buy(owner, sid, "hadir")
	g := owner.must(201, "POST", "/v1/spaces/"+sid+"/guests", map[string]any{"name": "Tamu", "pax_limit": 2})
	owner.must(204, "PUT", "/v1/spaces/"+sid+"/checkin-pin", map[string]any{"pin": "123456"})
	var key string
	if err := e.db.QueryRow(context.Background(), `SELECT checkin_key FROM spaces WHERE id=$1`, sid).Scan(&key); err != nil {
		t.Fatal(err)
	}
	staff := e.client()
	staff.must(401, "POST", "/v1/checkin/"+key+"/login", map[string]any{"pin": "000000"})
	tok := staff.must(200, "POST", "/v1/checkin/"+key+"/login", map[string]any{"pin": "123456"})["token"].(string)
	auth := []string{"Authorization", "Bearer " + tok}
	if code, _, _ := staff.do("GET", "/v1/checkin/"+key+"/pack", nil); code != 401 {
		t.Errorf("pack without token: got %d", code)
	}
	code, pack, _ := staff.do("GET", "/v1/checkin/"+key+"/pack", nil, auth...)
	if code != 200 || pack["key"] == "" {
		t.Fatalf("pack: %d", code)
	}
	gid := strings.ReplaceAll(g["id"].(string), "-", "")
	item := func(client string, practice bool) map[string]any {
		return map[string]any{"client_id": client, "guest_id": gid, "pax": 2, "practice": practice, "scanned_at": time.Now()}
	}
	sync := func(items ...map[string]any) []any {
		code, m, raw := staff.do("POST", "/v1/checkin/"+key+"/sync", map[string]any{"items": items}, auth...)
		if code != 200 {
			t.Fatalf("sync: %d %s", code, raw)
		}
		return m["results"].([]any)
	}
	practice := "00000000-0000-4000-8000-000000000001"
	first := "00000000-0000-4000-8000-000000000002"
	second := "00000000-0000-4000-8000-000000000003"
	sync(item(practice, true))
	r := owner.must(200, "GET", "/v1/spaces/"+sid+"/report", nil)
	if r["funnel"].(map[string]any)["attended"].(float64) != 0 {
		t.Error("practice check-in counted in report")
	}
	res := sync(item(first, false), item(first, false)) // retry of the same scan
	if res[0].(map[string]any)["duplicate"] == true || res[1].(map[string]any)["duplicate"] == true {
		t.Error("retried scan flagged as duplicate")
	}
	res = sync(item(second, false)) // a second device scanning the same guest
	if res[0].(map[string]any)["duplicate"] != true {
		t.Error("second real scan not flagged duplicate")
	}
	var n int
	if err := e.db.QueryRow(context.Background(), `SELECT count(*) FROM checkins WHERE space_id=$1 AND NOT practice`, sid).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 2 {
		t.Errorf("stored real check-ins = %d, want 2 (nothing lost, no retry double)", n)
	}
	r = owner.must(200, "GET", "/v1/spaces/"+sid+"/report", nil)
	f := r["funnel"].(map[string]any)
	if f["attended"].(float64) != 1 || f["attended_pax"].(float64) != 2 {
		t.Errorf("report attended=%v pax=%v, want 1 and 2", f["attended"], f["attended_pax"])
	}
	// QR payload verifies with the key handed to devices.
	if !strings.HasPrefix(e.app.qrPayload(sid, g["id"].(string)), "DTG1."+gid+".") {
		t.Error("qr payload format")
	}
}

// WhatsApp fetches the guest link to build its preview when the host sends it; that fetch
// must not mark the guest as opened or bind the device lock to the crawler.
func TestPreviewBotDoesNotOpenOrLock(t *testing.T) {
	e := setup(t)
	owner := e.user("o@x.id")
	sid := owner.space("bot")
	e.buy(owner, sid, "hadir")
	owner.must(204, "PUT", "/v1/spaces/"+sid+"/settings", map[string]any{"title": "Acara bot", "lock_device": true})
	owner.must(204, "POST", "/v1/spaces/"+sid+"/publish", nil)
	g := owner.must(201, "POST", "/v1/spaces/"+sid+"/guests", map[string]any{"name": "Tamu", "pax_limit": 1})
	path := "/u/bot?t=" + e.guestToken(g["id"].(string))
	state := func() (opened, device bool) {
		if err := e.db.QueryRow(context.Background(), `SELECT opened_at IS NOT NULL, device_id IS NOT NULL FROM guests WHERE id=$1`, g["id"]).Scan(&opened, &device); err != nil {
			t.Fatal(err)
		}
		return
	}
	code, _, html := e.client().do("GET", path, nil, "User-Agent", "WhatsApp/2.24.1 A")
	if code != 200 || !strings.Contains(html, `property="og:title" content="Acara bot"`) {
		t.Fatalf("bot fetch: %d, og tags present=%v", code, strings.Contains(html, "og:title"))
	}
	if o, d := state(); o || d {
		t.Errorf("after bot fetch: opened=%v device=%v, want both false", o, d)
	}
	guest := e.client()
	guest.do("GET", path, nil, "User-Agent", "Mozilla/5.0 (Linux; Android 14)")
	if o, d := state(); !o || !d {
		t.Errorf("after real open: opened=%v device=%v, want both true", o, d)
	}
	guest.must(204, "POST", "/v1/invite/"+e.guestToken(g["id"].(string))+"/rsvp", map[string]any{"attending": false})
}

// Every published template, including the styled ones, must render its demo page.
func TestTemplateDemosRender(t *testing.T) {
	e := setup(t)
	rows, err := e.db.Query(context.Background(), `SELECT id::text, coalesce(theme->>'style','') FROM templates WHERE status='published'`)
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for rows.Next() {
		var id, style string
		if err := rows.Scan(&id, &style); err != nil {
			t.Fatal(err)
		}
		n++
		code, _, html := e.client().do("GET", "/demo/"+id, nil)
		if code != 200 || !strings.Contains(html, `class="st-`+style+`"`) || !strings.Contains(html, "Buka Undangan") {
			t.Errorf("template %s (style %q): status %d", id, style, code)
		}
	}
	if n < 11 {
		t.Errorf("published templates = %d, want at least 11", n)
	}
}

func TestAdminTemplateStyleValidation(t *testing.T) {
	e := setup(t)
	adm := e.admin()
	theme := map[string]string{"primary": "#123456", "bg": "#FFFFFF", "text": "#000000", "font": "Lora", "style": "retro", "accent": "#ABCDEF", "preview": "/templates/retro.jpg"}
	body := map[string]any{"name": "Uji", "event_types": []string{"wisuda"}, "tier": "standard", "theme": theme, "status": "draft"}
	adm.must(200, "POST", "/v1/admin/templates", body)
	theme["style"] = "<script>"
	if code, _, _ := adm.do("POST", "/v1/admin/templates", body); code != 400 {
		t.Errorf("bad style: got %d, want 400", code)
	}
	theme["style"], theme["preview"] = "retro", "javascript:alert(1)"
	if code, _, _ := adm.do("POST", "/v1/admin/templates", body); code != 400 {
		t.Errorf("bad preview: got %d, want 400", code)
	}
}

func TestGuestLimitOnTrial(t *testing.T) {
	e := setup(t)
	a := e.user("a@x.id")
	sid := a.space("trial")
	for i := 0; i < 10; i++ {
		a.must(201, "POST", "/v1/spaces/"+sid+"/guests", map[string]any{"name": "T", "pax_limit": 1})
	}
	if code, _, _ := a.do("POST", "/v1/spaces/"+sid+"/guests", map[string]any{"name": "T11", "pax_limit": 1}); code != 402 {
		t.Errorf("11th guest on trial: got %d, want 402", code)
	}
	if code, _, _ := a.do("POST", "/v1/spaces/"+sid+"/publish", nil); code != 402 {
		t.Errorf("publish unpaid: got %d, want 402", code)
	}
}

// assetMissingID is a valid uuid that never matches a template row.
const assetMissingID = "00000000-0000-4000-8000-000000000000"

// The admin stores a template's custom view, guests see it, and clearing it restores the
// built-in layout.
func TestAdminTemplateAssetsCustomView(t *testing.T) {
	e := setup(t)
	adm := e.admin()
	theme := map[string]string{"primary": "#123456", "bg": "#FFFFFF", "text": "#000000", "font": "Lora"}
	tid := adm.must(200, "POST", "/v1/admin/templates", map[string]any{"name": "Aset Kustom", "event_types": []string{"pernikahan"},
		"tier": "standard", "theme": theme, "status": "published"})["id"].(string)
	path := "/v1/admin/templates/" + tid + "/assets"

	m := adm.must(200, "GET", path, nil)
	if m["html"] != "" || m["css"] != "" || m["js"] != "" || m["updated_at"] != nil {
		t.Fatalf("fresh assets = %v, want empty fields and null updated_at", m)
	}
	if code, _, _ := adm.do("GET", "/v1/admin/templates/"+assetMissingID+"/assets", nil); code != 404 {
		t.Errorf("GET assets of unknown template: got %d, want 404", code)
	}

	html := `<h1 class="custom-mark">{{.Title}}</h1><p>{{.C.Opening}}</p>`
	css := `.custom-mark{color:rgb(1,2,3)}`
	js := `window.dtgAsset = "asset-js";`
	adm.must(204, "PUT", path, map[string]any{"html": html, "css": css, "js": js})
	m = adm.must(200, "GET", path, nil)
	if m["html"] != html || m["css"] != css || m["js"] != js || m["updated_at"] == nil {
		t.Fatalf("stored assets = %v", m)
	}

	// A published space on that template renders the custom body, CSS and JS for guests.
	owner := e.user("owner@x.id")
	sid := owner.must(201, "POST", "/v1/spaces", map[string]any{"event_type": "pernikahan", "title": "Acara aset", "slug": "aset-undangan",
		"hosts": map[string]string{"name1": "A", "name2": "B"}, "template_id": tid})["id"].(string)
	e.buy(owner, sid, "akrab")
	owner.must(204, "POST", "/v1/spaces/"+sid+"/publish", nil)
	guest := e.client()
	code, _, page := guest.do("GET", "/u/aset-undangan", nil)
	if code != 200 {
		t.Fatalf("guest view: got %d", code)
	}
	for _, want := range []string{`<h1 class="custom-mark">Acara aset</h1>`, css, js, "dtg-custom"} {
		if !strings.Contains(page, want) {
			t.Errorf("custom guest view missing %q", want)
		}
	}

	adm.must(204, "PUT", path, map[string]any{"html": "", "css": "", "js": ""})
	m = adm.must(200, "GET", path, nil)
	if m["html"] != "" || m["css"] != "" || m["js"] != "" || m["updated_at"] != nil {
		t.Fatalf("cleared assets = %v, want empty fields and null updated_at", m)
	}
	code, _, page = guest.do("GET", "/u/aset-undangan", nil)
	if code != 200 {
		t.Fatalf("guest view after clear: got %d", code)
	}
	for _, gone := range []string{"custom-mark", "asset-js", "color:rgb(1,2,3)"} {
		if strings.Contains(page, gone) {
			t.Errorf("built-in layout still carries %q after clear", gone)
		}
	}
	if !strings.Contains(page, "Buka Undangan") {
		t.Error("built-in layout missing after clearing assets")
	}

	// Both writes are audited with per-field byte counts.
	rows, err := e.db.Query(context.Background(), `SELECT action, meta ? 'html' AND meta ? 'css' AND meta ? 'js'
		FROM audit_logs WHERE target_type='template' AND target_id=$1 AND action LIKE 'template.assets.%' ORDER BY id`, tid)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var actions []string
	for rows.Next() {
		var action string
		var sized bool
		if err := rows.Scan(&action, &sized); err != nil {
			t.Fatal(err)
		}
		if !sized {
			t.Errorf("%s audit meta lacks per-field sizes", action)
		}
		actions = append(actions, action)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if strings.Join(actions, ",") != "template.assets.save,template.assets.clear" {
		t.Errorf("template asset audit actions = %v", actions)
	}
}

func TestAdminTemplateAssetsValidation(t *testing.T) {
	e := setup(t)
	adm := e.admin()
	theme := map[string]string{"primary": "#123456", "bg": "#FFFFFF", "text": "#000000", "font": "Lora"}
	tid := adm.must(200, "POST", "/v1/admin/templates", map[string]any{"name": "Aset Validasi", "event_types": []string{"pernikahan"},
		"tier": "standard", "theme": theme, "status": "published"})["id"].(string)
	path := "/v1/admin/templates/" + tid + "/assets"

	for _, tc := range []struct {
		name string
		body map[string]any
	}{
		{"broken template action", map[string]any{"html": `<p>{{.Title</p>`}},
		{"complete document", map[string]any{"html": `<html><body><p>x</p></body></html>`}},
		{"doctype", map[string]any{"html": `<!DOCTYPE html><p>x</p>`}},
		{"head tag", map[string]any{"html": `<head><title>x</title></head>`}},
		{"uppercase body tag", map[string]any{"html": `<BODY>x</BODY>`}},
		{"html over 128 KiB", map[string]any{"html": strings.Repeat("a", maxTemplateAssetBytes+1)}},
		{"css over 128 KiB", map[string]any{"css": strings.Repeat("a", maxTemplateAssetBytes+1)}},
		{"js over 128 KiB", map[string]any{"js": strings.Repeat("a", maxTemplateAssetBytes+1)}},
		{"request body over 1 MiB", map[string]any{"html": strings.Repeat("a", (1<<20)+1)}},
		{"css without html", map[string]any{"css": "p{color:red}"}},
		{"js without html", map[string]any{"js": "window.x=1"}},
	} {
		if code, _, _ := adm.do("PUT", path, tc.body); code != 400 {
			t.Errorf("%s: got %d, want 400", tc.name, code)
		}
	}
	if code, _, _ := adm.do("PUT", "/v1/admin/templates/"+assetMissingID+"/assets", map[string]any{"html": "<p>x</p>"}); code != 404 {
		t.Errorf("PUT assets of unknown template: got %d, want 404", code)
	}

	var n int
	if err := e.db.QueryRow(context.Background(), `SELECT count(*) FROM template_assets WHERE template_id=$1`, tid).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 0 {
		t.Errorf("rejected payloads stored %d asset rows", n)
	}
}

func TestAdminTemplateAssetsRequiresAdmin(t *testing.T) {
	e := setup(t)
	owner := e.user("owner@x.id")
	path := "/v1/admin/templates/" + assetMissingID + "/assets"
	for _, tc := range []struct {
		method string
		body   any
		c      *client
	}{
		{"GET", nil, owner},
		{"PUT", map[string]any{"html": "<p>x</p>"}, owner},
		{"GET", nil, e.client()},
		{"PUT", map[string]any{"html": "<p>x</p>"}, e.client()},
	} {
		if code, _, _ := tc.c.do(tc.method, path, tc.body); code != 401 {
			t.Errorf("non-admin %s %s: got %d, want 401", tc.method, path, code)
		}
	}
}
