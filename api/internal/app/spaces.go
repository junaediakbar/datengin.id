package app

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

// spaceCtx is what spaceAccess loads once per request; handlers never re-check membership.
type spaceCtx struct {
	ID, Role, Status string
	Paid             bool
	Features         map[string]bool
	GuestLimit       *int
	GalleryLimit     *int
	Price            int64
}

func sp(c *gin.Context) *spaceCtx { return c.MustGet("space").(*spaceCtx) }

var eventTypes = map[string]bool{"pernikahan": true, "aqiqah": true, "khitanan": true, "ulang_tahun": true, "wisuda": true, "gathering": true}

func (a *App) spaceRoutes(v1 *gin.RouterGroup) {
	u := v1.Group("", a.requireUser)
	u.GET("/spaces", a.listSpaces)
	u.POST("/spaces", a.createSpace)
	u.POST("/join/:token", a.joinSpace)

	s := u.Group("/spaces/:id", a.spaceAccess)
	owner := s.Group("", ownerOnly)

	s.GET("", a.getSpace)
	s.PUT("/content", a.putContent)
	s.PUT("/settings", a.putSettings)
	s.PUT("/slug", a.putSlug)
	s.POST("/publish", a.publish)
	s.POST("/unpublish", a.unpublish)
	s.POST("/uploads", a.upload)
	s.GET("/report", a.report)

	s.GET("/sessions", a.listSessions)
	s.POST("/sessions", a.saveSession)
	s.PUT("/sessions/:sid", a.saveSession)
	s.DELETE("/sessions/:sid", a.deleteSession)

	s.GET("/wishes", func(c *gin.Context) {
		a.list(c, `SELECT id, name, message, hidden, created_at FROM wishes WHERE space_id=$1 ORDER BY created_at DESC`, sp(c).ID)
	})
	s.PUT("/wishes/:wid", a.moderateWish)
	s.GET("/gifts", func(c *gin.Context) {
		a.list(c, `SELECT id, name, method, amount, note, created_at FROM gifts WHERE space_id=$1 ORDER BY created_at DESC`, sp(c).ID)
	})
	s.GET("/gifts.xlsx", a.exportGifts)
	s.PUT("/checkin-pin", a.putCheckinPin)

	s.GET("/members", func(c *gin.Context) {
		a.list(c, `SELECT u.id, u.name, u.email, m.role FROM space_members m JOIN users u ON u.id=m.user_id
			WHERE m.space_id=$1 ORDER BY m.role DESC, m.created_at`, sp(c).ID)
	})
	owner.POST("/invites", a.createInvite)
	owner.DELETE("/members/:uid", a.removeMember)
	owner.GET("/gift", func(c *gin.Context) { a.one(c, `SELECT gift FROM spaces WHERE id=$1`, sp(c).ID) })
	owner.PUT("/gift", a.putGift)
	owner.GET("/orders", func(c *gin.Context) {
		a.list(c, `SELECT id, number, kind, package->>'name' AS package_name, subtotal, discount, total, status, created_at, paid_at
			FROM orders WHERE space_id=$1 ORDER BY created_at DESC`, sp(c).ID)
	})
	owner.POST("/orders/quote", a.quoteOrder)
	owner.POST("/orders", a.createOrder)

	a.guestRoutes(s)
}

// spaceAccess is the single tenant gate for /spaces/:id. Non-members get 404 so
// space ids are not confirmed to outsiders.
func (a *App) spaceAccess(c *gin.Context) {
	var s spaceCtx
	var pkg []byte
	err := a.db.QueryRow(c, `SELECT s.id, m.role, s.status, s.paid, s.package FROM space_members m
		JOIN spaces s ON s.id=m.space_id WHERE m.space_id=$1 AND m.user_id=$2`,
		c.Param("id"), c.GetString("user_id")).Scan(&s.ID, &s.Role, &s.Status, &s.Paid, &pkg)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || strings.Contains(err.Error(), "22P02") {
			fail(c, http.StatusNotFound, "tidak ditemukan")
			return
		}
		a.internal(c, err)
		return
	}
	var p struct {
		Features     map[string]any `json:"features"`
		GuestLimit   *int           `json:"guest_limit"`
		GalleryLimit *int           `json:"gallery_limit"`
		Price        int64          `json:"price"`
	}
	if err := json.Unmarshal(pkg, &p); err != nil {
		a.internal(c, err)
		return
	}
	s.Features = map[string]bool{}
	for k, v := range p.Features {
		if b, ok := v.(bool); ok {
			s.Features[k] = b
		}
	}
	s.GuestLimit, s.GalleryLimit, s.Price = p.GuestLimit, p.GalleryLimit, p.Price
	c.Set("space", &s)
	c.Next()
}

// ownerOnly keeps payments, recipient accounts and membership away from co-admins.
func ownerOnly(c *gin.Context) {
	if sp(c).Role != "owner" {
		fail(c, http.StatusForbidden, "hanya pemilik space")
		return
	}
	c.Next()
}

func requireFeature(c *gin.Context, f string) bool {
	if !sp(c).Features[f] {
		fail(c, http.StatusPaymentRequired, "fitur ini tersedia di paket yang lebih tinggi")
		return false
	}
	return true
}

func (a *App) listSpaces(c *gin.Context) {
	a.list(c, `SELECT s.id, s.slug, s.title, s.event_type, s.status, s.package->>'name' AS package_name, s.paid,
		s.active_until, m.role, (SELECT min(starts_at) FROM event_sessions e WHERE e.space_id=s.id) AS starts_at
		FROM space_members m JOIN spaces s ON s.id=m.space_id WHERE m.user_id=$1 ORDER BY s.created_at DESC`,
		c.GetString("user_id"))
}

func defaultContent(eventType string, hosts map[string]string) map[string]any {
	sections := []map[string]any{}
	for _, k := range []string{"opening", "hosts", "sessions", "story", "gallery", "rsvp", "gift", "wishes", "closing"} {
		sections = append(sections, map[string]any{"key": k, "visible": true})
	}
	opening := "Dengan penuh syukur, kami mengundang Bapak/Ibu/Saudara/i untuk hadir di acara kami."
	if eventType == "pernikahan" {
		opening = "Dengan memohon rahmat Tuhan Yang Maha Esa, kami bermaksud menyelenggarakan pernikahan kami."
	}
	return map[string]any{
		"hosts": hosts, "opening": opening, "closing": "Merupakan kehormatan bagi kami apabila Anda berkenan hadir.",
		"sections": sections, "gallery": []string{}, "story": []any{},
		"wa_message":       "Halo {nama},\n\nKami mengundang Anda ke acara kami. Detail dan konfirmasi kehadiran:\n{link}\n\nTerima kasih.",
		"public_pax_limit": 2,
	}
}

func (a *App) createSpace(c *gin.Context) {
	var req struct {
		EventType  string            `json:"event_type" binding:"required"`
		Title      string            `json:"title" binding:"required,min=2,max=120"`
		Slug       string            `json:"slug" binding:"required"`
		Hosts      map[string]string `json:"hosts"`
		TemplateID *string           `json:"template_id"`
	}
	if !bind(c, &req) {
		return
	}
	req.Slug = strings.ToLower(strings.TrimSpace(req.Slug))
	if !eventTypes[req.EventType] || !slugRe.MatchString(req.Slug) || len(req.Hosts) > 10 {
		fail(c, http.StatusBadRequest, "jenis acara atau slug tidak valid")
		return
	}
	for _, v := range req.Hosts {
		if len(v) > 200 {
			fail(c, http.StatusBadRequest, "data tidak valid")
			return
		}
	}
	uid := c.GetString("user_id")
	tx, err := a.db.Begin(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	defer tx.Rollback(c)
	var id string
	err = tx.QueryRow(c, `INSERT INTO spaces (owner_id, slug, event_type, title, package_code, package, active_until, template_id, content, checkin_key)
		SELECT $1, $2, $3, $4, p.code, to_jsonb(p), now() + make_interval(days => p.active_days),
		  (SELECT id FROM templates WHERE status='published' AND tier='standard' AND (id::text=$5 OR $5='') AND $3=ANY(event_types) ORDER BY id::text=$5 DESC LIMIT 1),
		  $6, $7
		FROM packages p WHERE p.code='gratis' RETURNING id`,
		uid, req.Slug, req.EventType, req.Title, deref(req.TemplateID), defaultContent(req.EventType, req.Hosts), randToken(12)).Scan(&id)
	if err != nil {
		a.dbErr(c, err)
		return
	}
	if _, err := tx.Exec(c, `INSERT INTO space_members (space_id, user_id, role) VALUES ($1,$2,'owner')`, id, uid); err != nil {
		a.internal(c, err)
		return
	}
	if err := tx.Commit(c); err != nil {
		a.internal(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func (a *App) getSpace(c *gin.Context) {
	a.one(c, `SELECT s.id, s.slug, s.slug_changed, s.event_type, s.title, s.status, s.package, s.paid, s.active_until,
		s.template_id, s.content, s.content_version, s.pin_hash IS NOT NULL AS has_pin, s.lock_device,
		s.checkin_key, s.checkin_pin_hash IS NOT NULL AS has_checkin_pin, s.suspended_reason, $2::text AS role,
		EXISTS(SELECT 1 FROM guests g WHERE g.space_id=s.id AND g.sent_at IS NOT NULL) AS has_sent,
		(SELECT theme FROM templates t WHERE t.id=s.template_id) AS theme
		FROM spaces s WHERE s.id=$1`, sp(c).ID, sp(c).Role)
}

func (a *App) putContent(c *gin.Context) {
	var req struct {
		Content    map[string]any `json:"content" binding:"required"`
		TemplateID string         `json:"template_id" binding:"required"`
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 256<<10)
	if !bind(c, &req) {
		return
	}
	s := sp(c)
	if g, ok := req.Content["gallery"].([]any); ok && s.GalleryLimit != nil && len(g) > *s.GalleryLimit {
		fail(c, http.StatusBadRequest, "jumlah foto galeri melebihi batas paket")
		return
	}
	var tier string
	err := a.db.QueryRow(c, `SELECT tier FROM templates WHERE id=$1 AND status='published'`, req.TemplateID).Scan(&tier)
	if err != nil {
		fail(c, http.StatusBadRequest, "template tidak tersedia")
		return
	}
	if tier == "premium" && !requireFeature(c, "premium") {
		return
	}
	if a.exec(c, `UPDATE spaces SET content=$2, template_id=$3, content_version=content_version+1, updated_at=now() WHERE id=$1`,
		s.ID, req.Content, req.TemplateID) {
		c.Status(http.StatusNoContent)
	}
}

func (a *App) putSettings(c *gin.Context) {
	var req struct {
		Title      string  `json:"title" binding:"required,min=2,max=120"`
		Pin        *string `json:"pin"` // nil = keep, "" = remove
		LockDevice bool    `json:"lock_device"`
	}
	if !bind(c, &req) {
		return
	}
	s := sp(c)
	if (req.LockDevice || (req.Pin != nil && *req.Pin != "")) && !requireFeature(c, "pin") {
		return
	}
	pinSQL, args := "pin_hash", []any{s.ID, req.Title, req.LockDevice}
	if req.Pin != nil {
		pinSQL = "NULL"
		if *req.Pin != "" {
			if len(*req.Pin) < 4 || len(*req.Pin) > 8 || nonDigit.MatchString(*req.Pin) {
				fail(c, http.StatusBadRequest, "PIN harus 4-8 angka")
				return
			}
			h, err := hashPassword(*req.Pin)
			if err != nil {
				a.internal(c, err)
				return
			}
			pinSQL, args = "$4", append(args, h)
		}
	}
	if a.exec(c, `UPDATE spaces SET title=$2, lock_device=$3, pin_hash=`+pinSQL+`, updated_at=now() WHERE id=$1`, args...) {
		c.Status(http.StatusNoContent)
	}
}

// putSlug allows one change, and only before any invitation was sent (SPC-04).
func (a *App) putSlug(c *gin.Context) {
	var req struct {
		Slug string `json:"slug" binding:"required"`
	}
	if !bind(c, &req) {
		return
	}
	slug := strings.ToLower(strings.TrimSpace(req.Slug))
	if !slugRe.MatchString(slug) {
		fail(c, http.StatusBadRequest, "slug tidak valid")
		return
	}
	tag, err := a.db.Exec(c, `UPDATE spaces SET slug=$2, slug_changed=true, updated_at=now() WHERE id=$1 AND NOT slug_changed
		AND NOT EXISTS(SELECT 1 FROM guests WHERE space_id=$1 AND sent_at IS NOT NULL)`, sp(c).ID, slug)
	if err != nil {
		a.dbErr(c, err)
		return
	}
	if tag.RowsAffected() == 0 {
		fail(c, http.StatusConflict, "slug hanya bisa diganti sekali dan sebelum undangan dikirim")
		return
	}
	c.Status(http.StatusNoContent)
}

func (a *App) publish(c *gin.Context) {
	s := sp(c)
	if !s.Paid {
		fail(c, http.StatusPaymentRequired, "pilih paket berbayar untuk menerbitkan undangan")
		return
	}
	tag, err := a.db.Exec(c, `UPDATE spaces SET status='published', updated_at=now() WHERE id=$1 AND status='draft' AND active_until>now()`, s.ID)
	if err != nil {
		a.internal(c, err)
		return
	}
	if tag.RowsAffected() == 0 {
		fail(c, http.StatusConflict, "space tidak dapat diterbitkan pada status ini")
		return
	}
	c.Status(http.StatusNoContent)
}

func (a *App) unpublish(c *gin.Context) {
	tag, err := a.db.Exec(c, `UPDATE spaces SET status='draft', updated_at=now() WHERE id=$1 AND status='published'`, sp(c).ID)
	if err != nil {
		a.internal(c, err)
		return
	}
	if tag.RowsAffected() == 0 {
		fail(c, http.StatusConflict, "space belum terbit")
		return
	}
	c.Status(http.StatusNoContent)
}

// upload stores images (already resized to WebP in the browser) and MP3 music.
func (a *App) upload(c *gin.Context) {
	fh, err := c.FormFile("file")
	if err != nil {
		fail(c, http.StatusBadRequest, "berkas tidak ditemukan")
		return
	}
	kind := c.PostForm("kind")
	// Music stays under Vercel's 4.5 MB function request body limit.
	max := map[string]int64{"image": 3 << 20, "music": 4 << 20}[kind]
	if max == 0 {
		fail(c, http.StatusBadRequest, "jenis berkas tidak valid")
		return
	}
	if fh.Size > max {
		fail(c, http.StatusRequestEntityTooLarge, "ukuran berkas melebihi batas")
		return
	}
	f, err := fh.Open()
	if err != nil {
		a.internal(c, err)
		return
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, max+1))
	if err != nil {
		a.internal(c, err)
		return
	}
	ext := ""
	switch ct := http.DetectContentType(data); {
	case kind == "image" && ct == "image/webp":
		ext = ".webp"
	case kind == "image" && ct == "image/jpeg":
		ext = ".jpg"
	case kind == "image" && ct == "image/png":
		ext = ".png"
	case kind == "music" && len(data) > 3 && (string(data[:3]) == "ID3" || (data[0] == 0xFF && data[1]&0xE0 == 0xE0)):
		ext = ".mp3"
	}
	if ext == "" {
		fail(c, http.StatusUnsupportedMediaType, "format berkas tidak didukung")
		return
	}
	name := sp(c).ID + "/" + randToken(12) + ext
	if err := a.storeUpload(c, name, data); err != nil {
		a.internal(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"url": a.uploadBase + name})
}

// storeUpload writes name (spaceID/file) under UploadDir, or to Vercel Blob
// when a token is configured, since a Vercel function's disk does not persist.
func (a *App) storeUpload(ctx context.Context, name string, data []byte) error {
	if a.cfg.BlobToken == "" {
		p := filepath.Join(a.cfg.UploadDir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			return err
		}
		return os.WriteFile(p, data, 0o644)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPut,
		a.cfg.BlobAPI+"/?pathname="+url.QueryEscape("uploads/"+name), bytes.NewReader(data))
	if err != nil {
		return err
	}
	// ponytail: mirrors @vercel/blob's server put() (undocumented REST, x-api-version 13), and
	// the 4.5 MB function body caps uploads; move to presigned client uploads if either bites.
	req.Header.Set("Authorization", "Bearer "+a.cfg.BlobToken)
	req.Header.Set("x-api-version", "13")
	req.Header.Set("x-vercel-blob-store-id", strings.Split(a.cfg.BlobToken, "_")[3])
	req.Header.Set("x-vercel-blob-access", "public")
	req.Header.Set("x-add-random-suffix", "0")
	resp, err := blobClient.Do(req)
	if err != nil {
		return fmt.Errorf("blob put: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<10))
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("blob put %s: %s", resp.Status, body)
	}
	var out struct {
		URL string `json:"url"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return fmt.Errorf("blob put response: %w", err)
	}
	// The gift QRIS check trusts uploadBase, so the stored URL must match it.
	if !strings.EqualFold(out.URL, a.uploadBase+name) {
		return fmt.Errorf("blob put: got url %q, want %q", out.URL, a.uploadBase+name)
	}
	return nil
}

var blobClient = &http.Client{Timeout: 30 * time.Second}

// ---- sessions ----

func (a *App) listSessions(c *gin.Context) {
	a.list(c, `SELECT id, code, name, starts_at, ends_at, venue, address, map_url, capacity, sort FROM event_sessions
		WHERE space_id=$1 ORDER BY sort, starts_at`, sp(c).ID)
}

func (a *App) saveSession(c *gin.Context) {
	var req struct {
		Name     string    `json:"name" binding:"required,max=100"`
		StartsAt time.Time `json:"starts_at" binding:"required"`
		EndsAt   time.Time `json:"ends_at" binding:"required"`
		Venue    string    `json:"venue" binding:"max=200"`
		Address  string    `json:"address" binding:"max=500"`
		MapURL   string    `json:"map_url" binding:"omitempty,url,max=1000"`
		Capacity *int      `json:"capacity" binding:"omitempty,min=1"`
		Sort     int       `json:"sort"`
	}
	if !bind(c, &req) {
		return
	}
	if !req.EndsAt.After(req.StartsAt) {
		fail(c, http.StatusBadRequest, "waktu selesai harus setelah waktu mulai")
		return
	}
	args := []any{sp(c).ID, req.Name, req.StartsAt, req.EndsAt, req.Venue, req.Address, req.MapURL, req.Capacity, req.Sort}
	if sid := c.Param("sid"); sid != "" {
		if a.exec(c, `UPDATE event_sessions SET name=$2, starts_at=$3, ends_at=$4, venue=$5, address=$6, map_url=$7, capacity=$8, sort=$9
			WHERE space_id=$1 AND id=$10`, append(args, sid)...) {
			c.Status(http.StatusNoContent)
		}
		return
	}
	var id string
	if err := a.db.QueryRow(c, `INSERT INTO event_sessions (space_id, name, starts_at, ends_at, venue, address, map_url, capacity, sort, code)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, append(args, randToken(6))...).Scan(&id); err != nil {
		a.dbErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

func (a *App) deleteSession(c *gin.Context) {
	if a.exec(c, `DELETE FROM event_sessions WHERE space_id=$1 AND id=$2`, sp(c).ID, c.Param("sid")) {
		c.Status(http.StatusNoContent)
	}
}

// ---- wishes, gift accounts, check-in pin ----

func (a *App) moderateWish(c *gin.Context) {
	var req struct {
		Hidden bool `json:"hidden"`
	}
	if !bind(c, &req) {
		return
	}
	if a.exec(c, `UPDATE wishes SET hidden=$3 WHERE space_id=$1 AND id=$2`, sp(c).ID, c.Param("wid"), req.Hidden) {
		c.Status(http.StatusNoContent)
	}
}

// putGift changes where guests send money. GFT-04 asks for OTP; until an OTP channel
// exists we require the owner's password and write an audit entry.
func (a *App) putGift(c *gin.Context) {
	var req struct {
		Password string `json:"password" binding:"required"`
		Accounts []struct {
			Bank   string `json:"bank" binding:"required,max=60"`
			Number string `json:"number" binding:"required,max=40"`
			Holder string `json:"holder" binding:"required,max=100"`
		} `json:"accounts" binding:"max=5,dive"`
		QrisURL string `json:"qris_url" binding:"max=300"`
	}
	if !bind(c, &req) || !requireFeature(c, "gift") {
		return
	}
	if req.QrisURL != "" && !strings.HasPrefix(req.QrisURL, a.uploadBase+sp(c).ID+"/") {
		fail(c, http.StatusBadRequest, "gambar QRIS tidak valid")
		return
	}
	uid := c.GetString("user_id")
	if !a.verifyUserPassword(c, uid, req.Password) {
		return
	}
	gift := map[string]any{"accounts": req.Accounts, "qris_url": req.QrisURL}
	if !a.exec(c, `UPDATE spaces SET gift=$2, updated_at=now() WHERE id=$1`, sp(c).ID, gift) {
		return
	}
	_ = a.audit(c, a.db, "user", uid, "space.gift_accounts_changed", "space", sp(c).ID, gift)
	c.Status(http.StatusNoContent)
}

func (a *App) putCheckinPin(c *gin.Context) {
	var req struct {
		Pin string `json:"pin" binding:"required,len=6,numeric"`
	}
	if !bind(c, &req) || !requireFeature(c, "checkin") {
		return
	}
	h, err := hashPassword(req.Pin)
	if err != nil {
		a.internal(c, err)
		return
	}
	if a.exec(c, `UPDATE spaces SET checkin_pin_hash=$2 WHERE id=$1`, sp(c).ID, h) {
		c.Status(http.StatusNoContent)
	}
}

// ---- co-admins ----

const maxCoadmins = 2

func (a *App) createInvite(c *gin.Context) {
	if !requireFeature(c, "coadmin") {
		return
	}
	var n int
	if err := a.db.QueryRow(c, `SELECT (SELECT count(*) FROM space_members WHERE space_id=$1 AND role='coadmin')`, sp(c).ID).Scan(&n); err != nil {
		a.internal(c, err)
		return
	}
	if n >= maxCoadmins {
		fail(c, http.StatusConflict, "maksimal 2 co-admin per space")
		return
	}
	tok := randToken(24)
	if _, err := a.db.Exec(c, `INSERT INTO space_invites (token_hash, space_id, expires_at) VALUES ($1,$2,now()+interval '7 days')`,
		sha(tok), sp(c).ID); err != nil {
		a.internal(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"link": a.cfg.BaseURL + "/app/join/" + tok})
}

func (a *App) joinSpace(c *gin.Context) {
	tx, err := a.db.Begin(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	defer tx.Rollback(c)
	var spaceID string
	err = tx.QueryRow(c, `UPDATE space_invites SET used_at=now() WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now()
		RETURNING space_id`, sha(c.Param("token"))).Scan(&spaceID)
	if err != nil {
		fail(c, http.StatusNotFound, "undangan co-admin tidak valid atau sudah dipakai")
		return
	}
	// Lock the space row so two concurrent joins cannot both pass the limit.
	var n int
	if err := tx.QueryRow(c, `SELECT (SELECT count(*) FROM space_members WHERE space_id=s.id AND role='coadmin')
		FROM spaces s WHERE s.id=$1 FOR UPDATE`, spaceID).Scan(&n); err != nil {
		a.internal(c, err)
		return
	}
	if n >= maxCoadmins {
		fail(c, http.StatusConflict, "maksimal 2 co-admin per space")
		return
	}
	if _, err := tx.Exec(c, `INSERT INTO space_members (space_id, user_id, role) VALUES ($1,$2,'coadmin')`, spaceID, c.GetString("user_id")); err != nil {
		a.dbErr(c, err)
		return
	}
	if err := tx.Commit(c); err != nil {
		a.internal(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"space_id": spaceID})
}

func (a *App) removeMember(c *gin.Context) {
	if a.exec(c, `DELETE FROM space_members WHERE space_id=$1 AND user_id=$2 AND role='coadmin'`, sp(c).ID, c.Param("uid")) {
		c.Status(http.StatusNoContent)
	}
}

// ---- report ----

func (a *App) report(c *gin.Context) {
	a.one(c, `SELECT
	  (SELECT json_build_object(
	    'guests', count(*), 'sent', count(sent_at), 'opened', count(opened_at),
	    'rsvp_yes', count(*) FILTER (WHERE rsvp_status='yes'), 'rsvp_no', count(*) FILTER (WHERE rsvp_status='no'),
	    'pax_yes', coalesce(sum(rsvp_pax) FILTER (WHERE rsvp_status='yes'),0),
	    'attended', count(*) FILTER (WHERE EXISTS(SELECT 1 FROM checkins k WHERE k.guest_id=g.id AND NOT k.practice)),
	    'attended_pax', coalesce((SELECT sum(pax) FROM checkins k WHERE k.space_id=$1 AND NOT k.practice AND NOT k.duplicate),0)
	  ) FROM guests g WHERE g.space_id=$1) AS funnel,
	  (SELECT coalesce(json_agg(x ORDER BY x.starts_at),'[]') FROM (
	    SELECT e.id, e.name, e.starts_at, e.capacity,
	      count(g.id) AS invited,
	      count(g.id) FILTER (WHERE g.rsvp_status='yes' AND (cardinality(g.rsvp_session_ids)=0 OR e.id=ANY(g.rsvp_session_ids))) AS rsvp_yes,
	      coalesce(sum(g.rsvp_pax) FILTER (WHERE g.rsvp_status='yes' AND (cardinality(g.rsvp_session_ids)=0 OR e.id=ANY(g.rsvp_session_ids))),0) AS pax_yes
	    FROM event_sessions e LEFT JOIN guests g ON g.space_id=e.space_id AND (cardinality(g.session_ids)=0 OR e.id=ANY(g.session_ids))
	    WHERE e.space_id=$1 GROUP BY e.id) x) AS sessions,
	  (SELECT count(*) FROM wishes WHERE space_id=$1) AS wishes,
	  (SELECT json_build_object('count', count(*), 'amount', coalesce(sum(amount),0)) FROM gifts WHERE space_id=$1) AS gifts`, sp(c).ID)
}

// maintain moves spaces through finished/archived and scrubs guest phone
// numbers 30 days after archiving. Every statement is idempotent.
func (a *App) maintain(ctx context.Context) error {
	stmts := []string{
		`UPDATE spaces s SET status='finished', updated_at=now() WHERE status='published'
		  AND (SELECT max(ends_at) FROM event_sessions e WHERE e.space_id=s.id) < now()`,
		`UPDATE spaces SET status='archived', updated_at=now() WHERE status IN ('draft','published','finished') AND active_until < now()`,
		`UPDATE guests g SET phone_enc=NULL, phone_hash=NULL FROM spaces s
		  WHERE s.id=g.space_id AND s.status='archived' AND s.updated_at < now()-interval '30 days' AND g.phone_enc IS NOT NULL`,
		`DELETE FROM sessions WHERE expires_at < now()`,
	}
	var errs []error
	for _, q := range stmts {
		if _, err := a.db.Exec(ctx, q); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// RunMaintenance runs maintain every 10 minutes until ctx is cancelled.
func (a *App) RunMaintenance(ctx context.Context) {
	t := time.NewTicker(10 * time.Minute)
	defer t.Stop()
	for {
		if err := a.maintain(ctx); err != nil && ctx.Err() == nil {
			slog.Error("maintenance failed", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// cronMaintenance lets Vercel Cron run maintain, because a suspended function
// instance does not keep RunMaintenance's ticker alive.
func (a *App) cronMaintenance(c *gin.Context) {
	want := "Bearer " + a.cfg.CronSecret
	if a.cfg.CronSecret == "" || subtle.ConstantTimeCompare([]byte(c.GetHeader("Authorization")), []byte(want)) != 1 {
		fail(c, http.StatusUnauthorized, "tidak diizinkan")
		return
	}
	if err := a.maintain(c); err != nil {
		a.internal(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}
