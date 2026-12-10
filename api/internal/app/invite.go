package app

import (
	"bytes"
	"crypto/sha256"
	"crypto/subtle"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

const deviceCookie = "dtg_dev"

//go:embed views/invite.js
var inviteJS []byte

// maxTemplateAssetBytes caps each admin-editable template asset field.
const maxTemplateAssetBytes = 128 << 10

// ponytail: UA allowlist of link-preview crawlers; if one slips through, move open/device
// tracking to a JS beacon on "Buka Undangan" (crawlers don't run JS).
var previewBot = regexp.MustCompile(`(?i)whatsapp|facebookexternalhit|facebot|telegrambot|twitterbot|slackbot|discordbot|linkedinbot|googlebot|bingbot|skypeuripreview|applebot`)

func (a *App) inviteRoutes(r *gin.Engine, v1 *gin.RouterGroup) {
	r.GET("/u/:slug", a.guestView)
	r.POST("/u/:slug/pin", a.limit("pin", 10), a.submitPin)
	r.GET("/u/:slug/qr.png", func(c *gin.Context) {
		g, ok := a.loadGuest(c, c.Query("t"))
		if !ok {
			return
		}
		a.writeQR(c, g.SpaceID, g.ID)
	})
	r.GET("/demo/:tid", a.demoView)

	// Shared runtime for built-in and custom templates; templates only add animations.
	r.GET("/static/invite.js", func(c *gin.Context) {
		c.Header("Content-Type", "application/javascript; charset=utf-8")
		c.Header("Cache-Control", "public, max-age=3600")
		c.Status(http.StatusOK)
		_, _ = c.Writer.Write(inviteJS)
	})

	t := v1.Group("/invite/:token", a.limit("invite", 30))
	t.POST("/rsvp", a.rsvp)
	t.POST("/wish", a.tokenWish)
	t.POST("/gift", a.tokenGift)

	p := v1.Group("/u/:slug", a.limit("public-invite", 6))
	p.POST("/rsvp", a.publicRSVP)
	p.POST("/wish", a.publicWish)
	p.POST("/report", a.reportAbuse)
}

// ---- view model ----

type content struct {
	Hosts    map[string]string              `json:"hosts"`
	Opening  string                         `json:"opening"`
	Closing  string                         `json:"closing"`
	Cover    string                         `json:"cover"`
	Gallery  []string                       `json:"gallery"`
	Music    string                         `json:"music"`
	Story    []struct{ Title, Text string } `json:"story"`
	Sections []struct {
		Key     string `json:"key"`
		Visible bool   `json:"visible"`
	} `json:"sections"`
	Colors         struct{ Primary string } `json:"colors"`
	Font           string                   `json:"font"`
	PublicPaxLimit int                      `json:"public_pax_limit"`
}

type sessionView struct {
	ID, Code, Name, Venue, Address, MapURL string
	StartsAt, EndsAt                       time.Time
	Capacity                               *int
}

type guestView struct {
	ID, SpaceID, Name, Token, RSVP, Table string
	PaxLimit, RSVPPax                     int
	SessionIDs, RSVPSessionIDs            []string
	Virtual                               bool
	DeviceID                              *string
	OpenedAt                              *time.Time
}

type wishView struct {
	Name, Message string
	At            time.Time
}

type giftInfo struct {
	Accounts []struct{ Bank, Number, Holder string } `json:"accounts"`
	QrisURL  string                                  `json:"qris_url"`
}

type inviteData struct {
	ID, Slug, Title, EventType, Status string
	TemplateID                         string
	Theme                              map[string]string
	Assets                             templateAssets
	Shown                              map[string]bool
	C                                  content
	Sessions                           []sessionView
	Guest                              *guestView
	Wishes                             []wishView
	Gift                               *giftInfo
	Features                           map[string]bool
	RSVPOpen, Preview, Demo, Locked    bool
	PageURL, OGImage, Description      string
	SessionCode                        string
	FirstStart                         time.Time
}

// templateAssets is the per-template custom view: an HTML body fragment plus CSS and JS
// injected by views/custom.html. Empty HTML means the template keeps the built-in layout.
type templateAssets struct {
	HTML, CSS, JS string
}

type spaceRow struct {
	ID, Slug, Title, EventType, Status string
	Paid                               bool
	ActiveUntil                        time.Time
	PinHash                            *string
	LockDevice                         bool
	TemplateID                         string
	Content, Package, Theme, Gift      []byte
	Assets                             templateAssets
}

func (a *App) loadSpaceBySlug(c *gin.Context, slug string) (*spaceRow, error) {
	var s spaceRow
	err := a.db.QueryRow(c, `SELECT s.id, s.slug, s.title, s.event_type, s.status, s.paid, s.active_until, s.pin_hash, s.lock_device,
		s.content, s.package, coalesce((SELECT theme FROM templates t WHERE t.id=s.template_id), '{}'), s.gift,
		coalesce(s.template_id::text, ''), coalesce(a.html, ''), coalesce(a.css, ''), coalesce(a.js, '')
		FROM spaces s LEFT JOIN template_assets a ON a.template_id=s.template_id WHERE s.slug=$1`, slug).Scan(&s.ID, &s.Slug, &s.Title, &s.EventType, &s.Status, &s.Paid, &s.ActiveUntil,
		&s.PinHash, &s.LockDevice, &s.Content, &s.Package, &s.Theme, &s.Gift, &s.TemplateID, &s.Assets.HTML, &s.Assets.CSS, &s.Assets.JS)
	return &s, err
}

func features(pkg []byte) map[string]bool {
	var p struct {
		Features map[string]any `json:"features"`
	}
	_ = json.Unmarshal(pkg, &p) // stored by us; a malformed snapshot just yields no features
	f := map[string]bool{}
	for k, v := range p.Features {
		if b, ok := v.(bool); ok {
			f[k] = b
		}
		if s, ok := v.(string); ok {
			f["watermark_"+s] = true
		}
	}
	return f
}

func (a *App) pinCookieName(spaceID string) string { return "dtg_pin_" + spaceID[:8] }

func (a *App) pinOK(c *gin.Context, s *spaceRow) bool {
	if s.PinHash == nil {
		return true
	}
	v, err := c.Cookie(a.pinCookieName(s.ID))
	return err == nil && subtle.ConstantTimeCompare([]byte(v), []byte(a.sign("pin", s.ID, *s.PinHash))) == 1
}

func (a *App) isMember(c *gin.Context, spaceID string) bool {
	uid, ok := a.sessionUser(c)
	if !ok {
		return false
	}
	var yes bool
	_ = a.db.QueryRow(c, `SELECT EXISTS(SELECT 1 FROM space_members WHERE space_id=$1 AND user_id=$2)`, spaceID, uid).Scan(&yes)
	return yes
}

func (a *App) deviceID(c *gin.Context) string {
	if v, err := c.Cookie(deviceCookie); err == nil && len(v) >= 16 && len(v) <= 64 {
		return v
	}
	v := randToken(16)
	a.setCookie(c, deviceCookie, v, 365*24*3600)
	return v
}

func (a *App) renderMessage(c *gin.Context, code int, title, msg string) {
	c.Status(code)
	if err := a.views.ExecuteTemplate(c.Writer, "message.html", gin.H{"Title": title, "Message": msg}); err != nil {
		a.internal(c, err)
	}
}

// guestView serves the invitation as server-rendered HTML so WhatsApp link previews
// get per-space Open Graph tags (GV-02).
func (a *App) guestView(c *gin.Context) {
	s, err := a.loadSpaceBySlug(c, c.Param("slug"))
	if errors.Is(err, pgx.ErrNoRows) {
		a.renderMessage(c, http.StatusNotFound, "Undangan tidak ditemukan", "Periksa kembali tautan yang Anda terima.")
		return
	}
	if err != nil {
		a.internal(c, err)
		return
	}
	preview := c.Query("preview") == "1" && a.isMember(c, s.ID)
	switch {
	case s.Status == "suspended":
		a.renderMessage(c, http.StatusGone, "Undangan ditangguhkan", "Undangan ini sedang ditinjau oleh datengin.id.")
		return
	case s.Status == "archived" || s.ActiveUntil.Before(time.Now()):
		a.renderMessage(c, http.StatusGone, "Undangan tidak aktif", "Masa aktif undangan ini sudah berakhir.")
		return
	case s.Status == "draft" && !preview:
		a.renderMessage(c, http.StatusNotFound, "Undangan belum terbit", "Undangan ini belum diterbitkan oleh penyelenggara.")
		return
	}
	if !preview && !a.pinOK(c, s) {
		c.Status(http.StatusOK)
		if err := a.views.ExecuteTemplate(c.Writer, "pin.html", gin.H{"Title": s.Title, "Slug": s.Slug, "Query": withoutPin(c.Request.URL.Query()), "Error": c.Query("pin") == "salah"}); err != nil {
			a.internal(c, err)
		}
		return
	}
	d, err := a.buildInvite(c, s, preview)
	if err != nil {
		a.internal(c, err)
		return
	}
	if tok := c.Query("t"); tok != "" {
		g, err := a.guestByToken(c, s.ID, tok)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			a.internal(c, err)
			return
		}
		// Link-preview crawlers fetch the guest URL when the host sends it; they must get the
		// OG tags but must not count as an open or claim the device lock.
		real := !preview && !previewBot.MatchString(c.Request.UserAgent())
		if g != nil && real && s.LockDevice {
			dev := a.deviceID(c)
			if g.DeviceID == nil {
				if _, err := a.db.Exec(c, `UPDATE guests SET device_id=$2 WHERE id=$1 AND device_id IS NULL`, g.ID, dev); err != nil {
					a.internal(c, err)
					return
				}
			} else if *g.DeviceID != dev {
				g, d.Locked = nil, true // forwarded link: show the invitation without personal data (GV-08)
			}
		}
		if g != nil && real && g.OpenedAt == nil {
			if _, err := a.db.Exec(c, `UPDATE guests SET opened_at=now() WHERE id=$1 AND opened_at IS NULL`, g.ID); err != nil {
				a.internal(c, err)
				return
			}
		}
		d.Guest = g
	}
	if d.Guest != nil {
		d.Description = "Kepada " + d.Guest.Name + ": " + d.Description
	}
	a.renderInvite(c, d)
}

func (a *App) renderInvite(c *gin.Context, d *inviteData) {
	c.Header("Cache-Control", "private, no-store")
	c.Header("Referrer-Policy", "no-referrer") // keep guest tokens out of Referer headers
	if d.Assets.HTML != "" {
		page, err := buildCustomPage(d)
		if err == nil {
			c.Status(http.StatusOK)
			if err := a.views.ExecuteTemplate(c.Writer, "custom.html", page); err != nil {
				slog.Error("custom template shell failed", "err", err, "template_id", d.TemplateID)
			}
			return
		}
		// A broken asset must not take the invitation down for guests: fall back to the built-in layout.
		slog.Error("custom template render failed, using built-in layout", "err", err, "template_id", d.TemplateID)
	}
	c.Status(http.StatusOK)
	if err := a.views.ExecuteTemplate(c.Writer, "invite.html", d); err != nil {
		a.internal(c, err)
	}
}

// customPage is the document shell around a template's own body fragment. Everything the
// guest cannot safely control (title, OG tags, noindex, theme variables, watermark, the
// shared invitation runtime) stays under the server's control.
type customPage struct {
	Title, Slug, EventType, Status string
	Description, PageURL, OGImage  string
	TemplateID                     string
	Theme                          map[string]string
	Guest                          *guestView
	FirstStart                     time.Time
	Features                       map[string]bool
	Preview, Demo                  bool
	Body                           template.HTML
	CSS                            template.CSS
	JS                             template.JS
}

func buildCustomPage(d *inviteData) (*customPage, error) {
	body, err := executeCustomBody(d)
	if err != nil {
		return nil, err
	}
	return &customPage{
		Title: d.Title, Slug: d.Slug, EventType: d.EventType, Status: d.Status,
		Description: d.Description, PageURL: d.PageURL, OGImage: d.OGImage, TemplateID: d.TemplateID,
		Theme: d.Theme, Guest: d.Guest, FirstStart: d.FirstStart, Features: d.Features,
		Preview: d.Preview, Demo: d.Demo, Body: template.HTML(body), CSS: template.CSS(d.Assets.CSS), JS: template.JS(d.Assets.JS),
	}, nil
}

// customBodies caches parsed body fragments by template id and content hash, so repeated
// guest views do not re-parse the template HTML on every request.
var customBodies sync.Map // key string → *template.Template

func executeCustomBody(d *inviteData) ([]byte, error) {
	sum := sha256.Sum256([]byte(d.Assets.HTML))
	key := d.TemplateID + ":" + hex.EncodeToString(sum[:8])
	var tmpl *template.Template
	if v, ok := customBodies.Load(key); ok {
		tmpl = v.(*template.Template)
	} else {
		parsed, err := template.New("custom-body").Funcs(viewFuncs).Parse(d.Assets.HTML)
		if err != nil {
			return nil, err
		}
		if v, loaded := customBodies.LoadOrStore(key, parsed); loaded {
			parsed = v.(*template.Template)
		}
		tmpl = parsed
	}
	var buf bytes.Buffer
	if err := tmpl.Execute(&buf, d); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// sectionShown maps the space's section order/visibility so custom templates can respect
// the sections a client hid. Keys missing from the map count as visible.
func sectionShown(c content) map[string]bool {
	m := make(map[string]bool, len(c.Sections))
	for _, s := range c.Sections {
		m[s.Key] = s.Visible
	}
	return m
}

func (a *App) buildInvite(c *gin.Context, s *spaceRow, preview bool) (*inviteData, error) {
	d := &inviteData{ID: s.ID, Slug: s.Slug, Title: s.Title, EventType: s.EventType, Status: s.Status, Preview: preview,
		Features: features(s.Package), SessionCode: c.Query("s"), RSVPOpen: s.Status == "published"}
	if err := json.Unmarshal(s.Content, &d.C); err != nil {
		return nil, err
	}
	if err := json.Unmarshal(s.Theme, &d.Theme); err != nil {
		return nil, err
	}
	if d.C.Colors.Primary != "" {
		d.Theme["primary"] = d.C.Colors.Primary
	}
	if d.C.Font != "" {
		d.Theme["font"] = d.C.Font
	}
	normTheme(d.Theme)
	d.TemplateID, d.Assets, d.Shown = s.TemplateID, s.Assets, sectionShown(d.C)
	if d.Features["gift"] {
		d.Gift = &giftInfo{}
		if err := json.Unmarshal(s.Gift, d.Gift); err != nil {
			return nil, err
		}
	}
	rows, err := a.db.Query(c, `SELECT id::text, code, name, venue, address, map_url, starts_at, ends_at, capacity FROM event_sessions
		WHERE space_id=$1 ORDER BY sort, starts_at`, s.ID)
	if err != nil {
		return nil, err
	}
	d.Sessions, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (sessionView, error) {
		var v sessionView
		err := r.Scan(&v.ID, &v.Code, &v.Name, &v.Venue, &v.Address, &v.MapURL, &v.StartsAt, &v.EndsAt, &v.Capacity)
		return v, err
	})
	if err != nil {
		return nil, err
	}
	if d.SessionCode != "" { // per-session link (SPC-03)
		d.Sessions = slices.DeleteFunc(d.Sessions, func(v sessionView) bool { return v.Code != d.SessionCode })
	}
	for _, v := range d.Sessions {
		if d.FirstStart.IsZero() || v.StartsAt.Before(d.FirstStart) {
			d.FirstStart = v.StartsAt
		}
	}
	wrows, err := a.db.Query(c, `SELECT name, message, created_at FROM wishes WHERE space_id=$1 AND NOT hidden ORDER BY created_at DESC LIMIT 100`, s.ID)
	if err != nil {
		return nil, err
	}
	d.Wishes, err = pgx.CollectRows(wrows, func(r pgx.CollectableRow) (wishView, error) {
		var w wishView
		err := r.Scan(&w.Name, &w.Message, &w.At)
		return w, err
	})
	if err != nil {
		return nil, err
	}
	d.PageURL = a.cfg.BaseURL + "/u/" + s.Slug
	if d.C.Cover != "" {
		d.OGImage = d.C.Cover
		if strings.HasPrefix(d.C.Cover, "/") { // disk uploads are site-relative; Blob URLs are absolute
			d.OGImage = a.cfg.BaseURL + d.C.Cover
		}
	}
	d.Description = strings.TrimSpace(d.C.Opening)
	if len(d.Description) > 150 {
		d.Description = d.Description[:150] + "…"
	}
	return d, nil
}

func (a *App) guestByToken(c *gin.Context, spaceID, token string) (*guestView, error) {
	var g guestView
	err := a.db.QueryRow(c, `SELECT id::text, space_id::text, name, token, rsvp_status, table_name, pax_limit, rsvp_pax,
		session_ids::text[], rsvp_session_ids::text[], rsvp_virtual, device_id, opened_at
		FROM guests WHERE token=$1 AND ($2='' OR space_id::text=$2)`, token, spaceID).Scan(&g.ID, &g.SpaceID, &g.Name, &g.Token,
		&g.RSVP, &g.Table, &g.PaxLimit, &g.RSVPPax, &g.SessionIDs, &g.RSVPSessionIDs, &g.Virtual, &g.DeviceID, &g.OpenedAt)
	if err != nil {
		return nil, err
	}
	return &g, nil
}

func withoutPin(q url.Values) string {
	q.Del("pin")
	return q.Encode()
}

func (a *App) submitPin(c *gin.Context) {
	s, err := a.loadSpaceBySlug(c, c.Param("slug"))
	if err != nil {
		a.dbErr(c, err)
		return
	}
	back := "/u/" + url.PathEscape(s.Slug) + "?" + c.PostForm("q")
	if s.PinHash != nil && checkPassword(*s.PinHash, c.PostForm("pin")) {
		a.setCookie(c, a.pinCookieName(s.ID), a.sign("pin", s.ID, *s.PinHash), 30*24*3600)
		c.Redirect(http.StatusSeeOther, back)
		return
	}
	q, _ := url.ParseQuery(c.PostForm("q"))
	q.Set("pin", "salah")
	c.Redirect(http.StatusSeeOther, "/u/"+url.PathEscape(s.Slug)+"?"+q.Encode())
}

// loadGuest resolves a token for the JSON APIs, enforcing space status, PIN and device lock.
// It writes the error response itself.
func (a *App) loadGuest(c *gin.Context, token string) (*guestView, bool) {
	g, err := a.guestByToken(c, "", token)
	if err != nil {
		fail(c, http.StatusNotFound, "undangan tidak ditemukan")
		return nil, false
	}
	var slug string
	if err := a.db.QueryRow(c, `SELECT slug FROM spaces WHERE id=$1`, g.SpaceID).Scan(&slug); err != nil {
		a.internal(c, err)
		return nil, false
	}
	s, err := a.loadSpaceBySlug(c, slug)
	if err != nil {
		a.internal(c, err)
		return nil, false
	}
	if s.Status == "suspended" || s.Status == "archived" || s.Status == "draft" {
		fail(c, http.StatusNotFound, "undangan tidak ditemukan")
		return nil, false
	}
	if !a.pinOK(c, s) {
		fail(c, http.StatusForbidden, "masukkan PIN undangan")
		return nil, false
	}
	if s.LockDevice && g.DeviceID != nil {
		if v, err := c.Cookie(deviceCookie); err != nil || v != *g.DeviceID {
			fail(c, http.StatusForbidden, "undangan ini terkunci di perangkat lain")
			return nil, false
		}
	}
	c.Set("space_status", s.Status)
	c.Set("space_pkg", s.Package)
	return g, true
}

// ---- RSVP ----

type rsvpReq struct {
	Attending  bool     `json:"attending"`
	Virtual    bool     `json:"virtual"`
	Pax        int      `json:"pax" binding:"min=0,max=20"`
	SessionIDs []string `json:"session_ids" binding:"max=20,dive,uuid"`
}

// saveRSVP validates pax and session capacity under row locks (GV-04) and stores the answer.
func (a *App) saveRSVP(c *gin.Context, tx pgx.Tx, spaceID, guestID string, req rsvpReq) (string, error) {
	var paxLimit int
	var allowed []string
	if err := tx.QueryRow(c, `SELECT pax_limit, session_ids::text[] FROM guests WHERE id=$1 AND space_id=$2 FOR UPDATE`,
		guestID, spaceID).Scan(&paxLimit, &allowed); err != nil {
		return "", err
	}
	if !req.Attending {
		_, err := tx.Exec(c, `UPDATE guests SET rsvp_status='no', rsvp_pax=0, rsvp_session_ids='{}', rsvp_virtual=false, rsvp_at=now() WHERE id=$1`, guestID)
		return "", err
	}
	if req.Virtual {
		_, err := tx.Exec(c, `UPDATE guests SET rsvp_status='yes', rsvp_pax=0, rsvp_session_ids='{}', rsvp_virtual=true, rsvp_at=now() WHERE id=$1`, guestID)
		return "", err
	}
	if req.Pax < 1 || req.Pax > paxLimit {
		return fmt.Sprintf("jumlah tamu maksimal %d orang", paxLimit), nil
	}
	// Lock this space's sessions so concurrent RSVPs cannot overfill a capacity.
	rows, err := tx.Query(c, `SELECT id::text, name, capacity FROM event_sessions WHERE space_id=$1 ORDER BY id FOR UPDATE`, spaceID)
	if err != nil {
		return "", err
	}
	type sess struct {
		id, name string
		capacity *int
	}
	all, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (sess, error) {
		var s sess
		err := r.Scan(&s.id, &s.name, &s.capacity)
		return s, err
	})
	if err != nil {
		return "", err
	}
	if len(req.SessionIDs) == 0 {
		for _, s := range all {
			if len(allowed) == 0 || slices.Contains(allowed, s.id) {
				req.SessionIDs = append(req.SessionIDs, s.id)
			}
		}
	}
	for _, id := range req.SessionIDs {
		i := slices.IndexFunc(all, func(s sess) bool { return s.id == id })
		if i < 0 || (len(allowed) > 0 && !slices.Contains(allowed, id)) {
			return "sesi tidak tersedia untuk undangan ini", nil
		}
		if cap := all[i].capacity; cap != nil {
			var used int
			if err := tx.QueryRow(c, `SELECT coalesce(sum(rsvp_pax),0) FROM guests WHERE space_id=$1 AND id<>$2 AND rsvp_status='yes'
				AND $3=ANY(rsvp_session_ids::text[])`, spaceID, guestID, id).Scan(&used); err != nil {
				return "", err
			}
			if used+req.Pax > *cap {
				return "kuota sesi " + all[i].name + " sudah penuh", nil
			}
		}
	}
	_, err = tx.Exec(c, `UPDATE guests SET rsvp_status='yes', rsvp_pax=$2, rsvp_session_ids=$3::uuid[], rsvp_virtual=false, rsvp_at=now() WHERE id=$1`,
		guestID, req.Pax, req.SessionIDs)
	return "", err
}

func (a *App) rsvp(c *gin.Context) {
	var req rsvpReq
	if !bind(c, &req) {
		return
	}
	g, ok := a.loadGuest(c, c.Param("token"))
	if !ok {
		return
	}
	if c.GetString("space_status") != "published" {
		fail(c, http.StatusConflict, "RSVP sudah ditutup")
		return
	}
	a.inTx(c, func(tx pgx.Tx) (string, error) { return a.saveRSVP(c, tx, g.SpaceID, g.ID, req) })
}

// inTx runs fn in a transaction; a non-empty message is a 400 for the user.
func (a *App) inTx(c *gin.Context, fn func(pgx.Tx) (string, error)) {
	tx, err := a.db.Begin(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	defer tx.Rollback(c)
	msg, err := fn(tx)
	if err != nil {
		a.dbErr(c, err)
		return
	}
	if msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	if err := tx.Commit(c); err != nil {
		a.internal(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

type wishReq struct {
	Name    string `json:"name" binding:"max=80"`
	Message string `json:"message" binding:"required,min=2,max=500"`
	Website string `json:"website"` // honeypot
}

func (a *App) tokenWish(c *gin.Context) {
	var req wishReq
	if !bind(c, &req) {
		return
	}
	g, ok := a.loadGuest(c, c.Param("token"))
	if !ok {
		return
	}
	if _, err := a.db.Exec(c, `INSERT INTO wishes (space_id, guest_id, name, message) VALUES ($1,$2,$3,$4)`,
		g.SpaceID, g.ID, g.Name, strings.TrimSpace(req.Message)); err != nil {
		a.internal(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (a *App) tokenGift(c *gin.Context) {
	var req struct {
		Method string `json:"method" binding:"required,oneof=transfer qris lainnya"`
		Amount *int64 `json:"amount" binding:"omitempty,min=0,max=1000000000"`
		Note   string `json:"note" binding:"max=200"`
	}
	if !bind(c, &req) {
		return
	}
	g, ok := a.loadGuest(c, c.Param("token"))
	if !ok {
		return
	}
	if !features(c.MustGet("space_pkg").([]byte))["gift"] {
		fail(c, http.StatusNotFound, "tidak tersedia")
		return
	}
	if _, err := a.db.Exec(c, `INSERT INTO gifts (space_id, guest_id, name, method, amount, note) VALUES ($1,$2,$3,$4,$5,$6)`,
		g.SpaceID, g.ID, g.Name, req.Method, req.Amount, req.Note); err != nil {
		a.internal(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// ---- public link (no guest list) ----

func (a *App) publishedBySlug(c *gin.Context) (*spaceRow, bool) {
	s, err := a.loadSpaceBySlug(c, c.Param("slug"))
	if err != nil {
		a.dbErr(c, err)
		return nil, false
	}
	if s.Status != "published" || !a.pinOK(c, s) {
		fail(c, http.StatusNotFound, "undangan tidak tersedia")
		return nil, false
	}
	return s, true
}

// publicRSVP lets unlisted guests answer from the general link (GV-07). Spam protection:
// honeypot field, per-IP rate limit, duplicate numbers and the package guest limit.
// Cloudflare Turnstile is in the PRD but needs a site key that is not configured yet.
func (a *App) publicRSVP(c *gin.Context) {
	var req struct {
		rsvpReq
		Name    string `json:"name" binding:"required,min=2,max=120"`
		Phone   string `json:"phone" binding:"required,max=20"`
		Website string `json:"website"`
	}
	if !bind(c, &req) {
		return
	}
	if req.Website != "" {
		c.JSON(http.StatusOK, gin.H{"token": ""})
		return
	}
	s, ok := a.publishedBySlug(c)
	if !ok {
		return
	}
	var ct content
	if err := json.Unmarshal(s.Content, &ct); err != nil {
		a.internal(c, err)
		return
	}
	limit := max(ct.PublicPaxLimit, 1)
	g := guestIn{Name: req.Name, Phone: req.Phone, PaxLimit: limit, Grp: "Tautan umum"}
	if msg := g.normalize(); msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	var token, msg string
	tx, err := a.db.Begin(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	defer tx.Rollback(c)
	var dup bool
	var count int
	var guestLimit *int
	if err := tx.QueryRow(c, `SELECT EXISTS(SELECT 1 FROM guests WHERE space_id=$1 AND phone_hash=hmac($2,$3,'sha256')),
		(SELECT count(*) FROM guests WHERE space_id=$1), (SELECT (package->>'guest_limit')::int FROM spaces WHERE id=$1 FOR UPDATE)`,
		s.ID, g.Phone, a.hashKey).Scan(&dup, &count, &guestLimit); err != nil {
		a.internal(c, err)
		return
	}
	if dup {
		fail(c, http.StatusConflict, "nomor ini sudah terdaftar; gunakan tautan undangan pribadi Anda")
		return
	}
	if guestLimit != nil && count >= *guestLimit {
		fail(c, http.StatusConflict, "pendaftaran sudah ditutup")
		return
	}
	id, err := a.insertGuest(c, tx, s.ID, g, "public")
	if err != nil {
		a.dbErr(c, err)
		return
	}
	if msg, err = a.saveRSVP(c, tx, s.ID, id, req.rsvpReq); err != nil {
		a.dbErr(c, err)
		return
	}
	if msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	if err := tx.QueryRow(c, `SELECT token FROM guests WHERE id=$1`, id).Scan(&token); err != nil {
		a.internal(c, err)
		return
	}
	if err := tx.Commit(c); err != nil {
		a.internal(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"token": token})
}

func (a *App) publicWish(c *gin.Context) {
	var req wishReq
	if !bind(c, &req) {
		return
	}
	if req.Website != "" {
		c.Status(http.StatusNoContent)
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		fail(c, http.StatusBadRequest, "nama wajib diisi")
		return
	}
	s, ok := a.publishedBySlug(c)
	if !ok {
		return
	}
	if _, err := a.db.Exec(c, `INSERT INTO wishes (space_id, name, message) VALUES ($1,$2,$3)`,
		s.ID, strings.TrimSpace(req.Name), strings.TrimSpace(req.Message)); err != nil {
		a.internal(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (a *App) reportAbuse(c *gin.Context) {
	var req struct {
		Reason string `json:"reason" binding:"required,min=5,max=500"`
	}
	if !bind(c, &req) {
		return
	}
	s, err := a.loadSpaceBySlug(c, c.Param("slug"))
	if err != nil {
		a.dbErr(c, err)
		return
	}
	if _, err := a.db.Exec(c, `INSERT INTO abuse_reports (space_id, reason) VALUES ($1,$2)`, s.ID, req.Reason); err != nil {
		a.internal(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// demoHosts is sample content per event type: title, host name, detail.
var demoHosts = map[string][3]string{
	"aqiqah":      {"Aqiqah Aisyah", "Aisyah Nur Zahra", "Putri dari Bapak Fajar & Ibu Laila"},
	"khitanan":    {"Khitanan Arka", "Arka Pratama", "Putra dari Bapak Hadi & Ibu Sari"},
	"ulang_tahun": {"Raka's 30th!", "Raka Aditya", "Ayo datang & berpesta!"},
	"wisuda":      {"Syukuran Wisuda Nadia", "Nadia Putri, S.Ds.", "Desain Komunikasi Visual, ITB"},
	"gathering":   {"Gathering Tim 2027", "PT Maju Bersama", "Malam keakraban seluruh karyawan"},
}

// demoView renders a template with sample content for the public gallery (WEB-02).
func (a *App) demoView(c *gin.Context) {
	var name string
	var theme []byte
	var types []string
	var assets templateAssets
	err := a.db.QueryRow(c, `SELECT t.name, t.theme, t.event_types, coalesce(a.html, ''), coalesce(a.css, ''), coalesce(a.js, '')
		FROM templates t LEFT JOIN template_assets a ON a.template_id=t.id
		WHERE t.id=$1 AND t.status='published'`, c.Param("tid")).Scan(&name, &theme, &types, &assets.HTML, &assets.CSS, &assets.JS)
	if err != nil {
		a.renderMessage(c, http.StatusNotFound, "Template tidak ditemukan", "Template ini tidak tersedia.")
		return
	}
	d := &inviteData{Slug: "demo", Title: "Rina & Dimas", EventType: types[0], Status: "published", Demo: true,
		TemplateID: c.Param("tid"), Assets: assets,
		Features: map[string]bool{"gift": true, "watermark_small": true}, RSVPOpen: false}
	if err := json.Unmarshal(theme, &d.Theme); err != nil {
		a.internal(c, err)
		return
	}
	normTheme(d.Theme)
	d.C = content{
		Hosts:   map[string]string{"name1": "Rina Lestari", "name2": "Dimas Pratama", "parents1": "Putri dari Bpk. Hadi & Ibu Sari", "parents2": "Putra dari Bpk. Agus & Ibu Wati"},
		Opening: "Dengan memohon rahmat Tuhan Yang Maha Esa, kami bermaksud menyelenggarakan pernikahan kami.",
		Closing: "Merupakan kehormatan bagi kami apabila Anda berkenan hadir. Template: " + name,
	}
	if demo, ok := demoHosts[types[0]]; ok {
		d.Title = demo[0]
		d.C.Hosts = map[string]string{"name": demo[1], "detail": demo[2]}
		d.C.Opening = "Dengan penuh syukur, kami mengundang Bapak/Ibu/Saudara/i untuk hadir di acara kami."
	}
	if qTitle := strings.TrimSpace(c.Query("title")); qTitle != "" {
		r := []rune(qTitle)
		if len(r) > 80 {
			qTitle = string(r[:80])
		}
		d.Title = qTitle
	}
	// Classic templates render the built-in layout, which only shows a cover photo when the host
	// uploads one. In the demo the concept illustration stands in for it, so the preview shows the
	// artwork the guest actually gets. Styled templates keep their own cover assets untouched.
	if assets.HTML == "" {
		if p := d.Theme["preview"]; p != "" {
			d.C.Cover = p
		}
	}
	for _, k := range []string{"opening", "hosts", "sessions", "rsvp", "gift", "wishes", "closing"} {
		d.C.Sections = append(d.C.Sections, struct {
			Key     string `json:"key"`
			Visible bool   `json:"visible"`
		}{k, true})
	}
	d.Shown = sectionShown(d.C)
	start := time.Now().AddDate(0, 2, 0).Truncate(24 * time.Hour).Add(3 * time.Hour)
	d.Sessions = []sessionView{{Name: "Akad", Venue: "Masjid Raya", Address: "Jl. Merdeka No. 1, Bandung", StartsAt: start, EndsAt: start.Add(2 * time.Hour)},
		{Name: "Resepsi", Venue: "Gedung Serbaguna", Address: "Jl. Asia Afrika No. 8, Bandung", StartsAt: start.Add(4 * time.Hour), EndsAt: start.Add(7 * time.Hour)}}
	if types[0] != "pernikahan" { // akad/resepsi only make sense for weddings
		d.Sessions = d.Sessions[1:]
		d.Sessions[0].Name = "Acara"
		start = d.Sessions[0].StartsAt
	}
	d.FirstStart = start
	d.Gift = &giftInfo{Accounts: []struct{ Bank, Number, Holder string }{{"BCA", "1234567890", "Rina Lestari"}}}
	d.Wishes = []wishView{{"Sinta", "Selamat ya, semoga bahagia selalu!", time.Now()}}
	guestName := "Bapak/Ibu Tamu"
	if qGuest := strings.TrimSpace(c.Query("guest")); qGuest != "" {
		r := []rune(qGuest)
		if len(r) > 80 {
			qGuest = string(r[:80])
		}
		guestName = qGuest
	}
	d.Guest = &guestView{Name: guestName, RSVP: "pending", PaxLimit: 2}
	a.renderInvite(c, d)
}

// ---- template helpers ----

// templateStyles are the layouts invite.html knows; "" is the plain classic layout.
var templateStyles = map[string]bool{"": true, "batik": true, "botanical": true, "islami": true, "retro": true, "editorial": true}

// normTheme fills optional theme keys so older templates keep rendering as before.
func normTheme(t map[string]string) {
	if t["accent"] == "" {
		t["accent"] = t["primary"]
	}
	if t["on_primary"] == "" {
		t["on_primary"] = "#FFFFFF"
	}
	if !templateStyles[t["style"]] {
		t["style"] = ""
	}
}

var eventLabels = map[string]string{"pernikahan": "Pernikahan", "aqiqah": "Aqiqah", "khitanan": "Khitanan",
	"ulang_tahun": "Ulang Tahun", "wisuda": "Wisuda", "gathering": "Gathering"}

var idDays = []string{"Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"}
var idMonths = []string{"", "Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"}

var viewFuncs = template.FuncMap{
	"idDate": func(t time.Time) string {
		t = t.In(wib)
		return fmt.Sprintf("%s, %d %s %d", idDays[t.Weekday()], t.Day(), idMonths[t.Month()], t.Year())
	},
	"idTime": func(t time.Time) string { return t.In(wib).Format("15.04") + " WIB" },
	"iso":    func(t time.Time) string { return t.UTC().Format(time.RFC3339) },
	"calURL": func(title string, s sessionView) string {
		f := "20060102T150405Z"
		return "https://calendar.google.com/calendar/render?" + url.Values{
			"action": {"TEMPLATE"}, "text": {title + " - " + s.Name},
			"dates": {s.StartsAt.UTC().Format(f) + "/" + s.EndsAt.UTC().Format(f)}, "location": {s.Venue + ", " + s.Address},
		}.Encode()
	},
	"has":        func(list []string, v string) bool { return slices.Contains(list, v) },
	"eventLabel": func(t string) string { return eventLabels[t] },
	"shown": func(m map[string]bool, key string) bool {
		v, ok := m[key]
		return !ok || v
	},
	"seq": func(n int) []int {
		s := make([]int, n)
		for i := range s {
			s[i] = i + 1
		}
		return s
	},
	"fontURL": func(f string) template.URL {
		// Regular weight only: script and display faces (Great Vibes, Shrikhand) have no bold.
		return template.URL("https://fonts.googleapis.com/css2?family=" + url.QueryEscape(f) + "&display=swap")
	},
	"safeColor": func(s string) template.CSS {
		if hexColor.MatchString(s) {
			return template.CSS(s)
		}
		return "#C2410C"
	},
}
