package app

import (
	"html/template"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

func (a *App) adminRoutes(v1 *gin.RouterGroup) {
	g := v1.Group("/admin", a.requireAdmin)
	g.GET("/me", func(c *gin.Context) { a.one(c, `SELECT id, email FROM admins WHERE id=$1`, c.GetString("admin_id")) })
	g.GET("/dashboard", a.adminDashboard)

	g.GET("/clients", func(c *gin.Context) {
		a.list(c, `SELECT u.id, u.email, u.name, u.disabled_at, u.created_at,
			(SELECT count(*) FROM space_members m WHERE m.user_id=u.id AND m.role='owner') AS spaces,
			(SELECT coalesce(sum(total),0) FROM orders o WHERE o.user_id=u.id AND o.status='paid') AS spent
			FROM users u WHERE $1='' OR u.email ILIKE '%'||$1||'%' OR u.name ILIKE '%'||$1||'%'
			ORDER BY u.created_at DESC LIMIT 200`, c.Query("q"))
	})
	g.GET("/clients/:id", func(c *gin.Context) {
		a.one(c, `SELECT u.id, u.email, u.name, u.disabled_at, u.created_at,
			(SELECT coalesce(json_agg(s ORDER BY s.created_at DESC),'[]') FROM (SELECT id, slug, title, status, package_code, active_until, created_at
			  FROM spaces WHERE owner_id=u.id) s) AS spaces,
			(SELECT coalesce(json_agg(o ORDER BY o.created_at DESC),'[]') FROM (SELECT id, number, total, status, created_at
			  FROM orders WHERE user_id=u.id) o) AS orders
			FROM users u WHERE u.id=$1`, c.Param("id"))
	})
	g.POST("/clients/:id/disable", a.adminDisableClient)
	g.POST("/clients/:id/reset-password", a.adminResetPassword)

	g.GET("/orders", func(c *gin.Context) {
		a.list(c, `SELECT o.id, o.number, o.kind, o.package->>'name' AS package_name, o.subtotal, o.discount, o.total, o.promo_code,
			o.status, o.payment_method, o.payment_ref, o.created_at, o.paid_at, u.email, u.name, s.title AS space_title, s.slug
			FROM orders o JOIN users u ON u.id=o.user_id JOIN spaces s ON s.id=o.space_id
			WHERE ($1='' OR o.status=$1) AND ($2='' OR o.number ILIKE '%'||$2||'%' OR u.email ILIKE '%'||$2||'%')
			ORDER BY o.created_at DESC LIMIT 300`, c.Query("status"), c.Query("q"))
	})
	g.POST("/orders/:id/confirm", a.adminConfirmOrder)
	g.POST("/orders/:id/cancel", a.adminOrderStatus("pending", "cancelled"))
	g.POST("/orders/:id/refund", a.adminOrderStatus("paid", "refunded"))

	g.GET("/packages", func(c *gin.Context) { a.list(c, `SELECT * FROM packages ORDER BY sort`) })
	g.POST("/packages", a.adminSavePackage)
	g.PUT("/packages/:id", a.adminSavePackage)

	g.GET("/templates", func(c *gin.Context) { a.list(c, `SELECT * FROM templates ORDER BY created_at`) })
	g.POST("/templates", a.adminSaveTemplate)
	g.PUT("/templates/:id", a.adminSaveTemplate)
	g.GET("/templates/:id/assets", func(c *gin.Context) {
		a.one(c, `SELECT coalesce(a.html,'') AS html, coalesce(a.css,'') AS css, coalesce(a.js,'') AS js, a.updated_at
			FROM templates t LEFT JOIN template_assets a ON a.template_id=t.id WHERE t.id=$1`, c.Param("id"))
	})
	g.PUT("/templates/:id/assets", a.adminSaveTemplateAssets)

	g.GET("/promos", func(c *gin.Context) { a.list(c, `SELECT * FROM promos ORDER BY created_at DESC`) })
	g.POST("/promos", a.adminSavePromo)
	g.PUT("/promos/:id", a.adminSavePromo)

	g.GET("/faqs", func(c *gin.Context) { a.list(c, `SELECT * FROM faqs ORDER BY sort`) })
	g.POST("/faqs", a.adminSaveFAQ)
	g.PUT("/faqs/:id", a.adminSaveFAQ)
	g.DELETE("/faqs/:id", func(c *gin.Context) {
		if a.exec(c, `DELETE FROM faqs WHERE id=$1`, c.Param("id")) {
			_ = a.audit(c, a.db, "admin", c.GetString("admin_id"), "faq.delete", "faq", c.Param("id"), nil)
			c.Status(http.StatusNoContent)
		}
	})
	g.GET("/pages", func(c *gin.Context) { a.list(c, `SELECT * FROM pages ORDER BY slug`) })
	g.PUT("/pages/:slug", a.adminSavePage)

	g.GET("/spaces", func(c *gin.Context) {
		a.list(c, `SELECT s.id, s.slug, s.title, s.status, s.package_code, s.suspended_reason, s.active_until, u.email,
			(SELECT count(*) FROM abuse_reports r WHERE r.space_id=s.id AND r.resolved_at IS NULL) AS open_reports
			FROM spaces s JOIN users u ON u.id=s.owner_id
			WHERE $1='' OR s.slug ILIKE '%'||$1||'%' OR s.title ILIKE '%'||$1||'%' OR u.email ILIKE '%'||$1||'%'
			ORDER BY s.created_at DESC LIMIT 200`, c.Query("q"))
	})
	g.GET("/reports", func(c *gin.Context) {
		a.list(c, `SELECT r.id, r.reason, r.created_at, r.resolved_at, s.id AS space_id, s.slug, s.title, s.status
			FROM abuse_reports r JOIN spaces s ON s.id=r.space_id ORDER BY r.resolved_at NULLS FIRST, r.created_at DESC LIMIT 200`)
	})
	g.POST("/reports/:id/resolve", func(c *gin.Context) {
		if a.exec(c, `UPDATE abuse_reports SET resolved_at=now() WHERE id=$1 AND resolved_at IS NULL`, c.Param("id")) {
			_ = a.audit(c, a.db, "admin", c.GetString("admin_id"), "report.resolve", "abuse_report", c.Param("id"), nil)
			c.Status(http.StatusNoContent)
		}
	})
	g.POST("/spaces/:id/suspend", a.adminSuspend)
	g.POST("/spaces/:id/unsuspend", func(c *gin.Context) {
		// Back to draft: the owner republishes after review (status table: Ditangguhkan → Terbit, setelah ditinjau).
		if a.exec(c, `UPDATE spaces SET status='draft', suspended_reason=NULL, updated_at=now() WHERE id=$1 AND status='suspended'`, c.Param("id")) {
			_ = a.audit(c, a.db, "admin", c.GetString("admin_id"), "space.unsuspend", "space", c.Param("id"), nil)
			c.Status(http.StatusNoContent)
		}
	})

	g.GET("/audit", func(c *gin.Context) {
		a.list(c, `SELECT l.id, l.actor_type, l.actor_id, coalesce(ad.email, u.email) AS actor_email, l.action, l.target_type,
			l.target_id, l.meta, l.created_at FROM audit_logs l
			LEFT JOIN admins ad ON l.actor_type='admin' AND ad.id=l.actor_id LEFT JOIN users u ON l.actor_type='user' AND u.id=l.actor_id
			ORDER BY l.id DESC LIMIT 300`)
	})
}

func (a *App) adminDashboard(c *gin.Context) {
	a.one(c, `SELECT
		(SELECT coalesce(sum(total),0) FROM orders WHERE status='paid') AS revenue,
		(SELECT coalesce(sum(total),0) FROM orders WHERE status='paid' AND paid_at > now()-interval '30 days') AS revenue_30d,
		(SELECT count(*) FROM orders WHERE status='paid') AS paid_orders,
		(SELECT count(*) FROM orders WHERE status='pending') AS pending_orders,
		(SELECT count(*) FROM spaces WHERE status='published') AS active_spaces,
		(SELECT count(*) FROM spaces) AS total_spaces,
		(SELECT count(*) FROM users) AS clients,
		(SELECT count(*) FROM abuse_reports WHERE resolved_at IS NULL) AS open_reports,
		(SELECT json_object_agg(package_code, n) FROM (SELECT package_code, count(*) n FROM spaces WHERE paid GROUP BY 1) x) AS by_package,
		(SELECT coalesce(json_agg(x ORDER BY x.starts_at),'[]') FROM (
		  SELECT e.name, e.starts_at, s.title, s.slug FROM event_sessions e JOIN spaces s ON s.id=e.space_id
		  WHERE e.starts_at BETWEEN now() AND now()+interval '14 days' AND s.status='published' ORDER BY e.starts_at LIMIT 20) x) AS upcoming`)
}

func (a *App) adminDisableClient(c *gin.Context) {
	var req struct {
		Disabled bool `json:"disabled"`
	}
	if !bind(c, &req) {
		return
	}
	id := c.Param("id")
	tx, err := a.db.Begin(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	defer tx.Rollback(c)
	tag, err := tx.Exec(c, `UPDATE users SET disabled_at=CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1`, id, req.Disabled)
	if err != nil || tag.RowsAffected() == 0 {
		a.dbErr(c, orNoRows(err))
		return
	}
	if req.Disabled {
		if _, err := tx.Exec(c, `DELETE FROM sessions WHERE user_id=$1`, id); err != nil {
			a.internal(c, err)
			return
		}
	}
	if err := a.audit(c, tx, "admin", c.GetString("admin_id"), "client.set_disabled", "user", id, gin.H{"disabled": req.Disabled}); err != nil {
		a.internal(c, err)
		return
	}
	if err := tx.Commit(c); err != nil {
		a.internal(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func orNoRows(err error) error {
	if err == nil {
		return pgx.ErrNoRows
	}
	return err
}

// adminResetPassword sets a one-time random password the admin passes to the client
// (no email channel yet). All the client's sessions are revoked.
func (a *App) adminResetPassword(c *gin.Context) {
	pw := randToken(9)
	hash, err := hashPassword(pw)
	if err != nil {
		a.internal(c, err)
		return
	}
	id := c.Param("id")
	if !a.exec(c, `UPDATE users SET password_hash=$2 WHERE id=$1`, id, hash) {
		return
	}
	if _, err := a.db.Exec(c, `DELETE FROM sessions WHERE user_id=$1`, id); err != nil {
		a.internal(c, err)
		return
	}
	_ = a.audit(c, a.db, "admin", c.GetString("admin_id"), "client.reset_password", "user", id, nil)
	c.JSON(http.StatusOK, gin.H{"password": pw})
}

func (a *App) adminConfirmOrder(c *gin.Context) {
	var req struct {
		Method string `json:"method" binding:"required,max=40"`
		Ref    string `json:"ref" binding:"max=100"`
	}
	if !bind(c, &req) {
		return
	}
	tx, err := a.db.Begin(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	defer tx.Rollback(c)
	ok, err := a.confirmOrder(c, tx, c.Param("id"), req.Method, req.Ref)
	if err != nil {
		a.dbErr(c, err)
		return
	}
	if !ok {
		fail(c, http.StatusConflict, "pesanan tidak dalam status menunggu pembayaran")
		return
	}
	if err := a.audit(c, tx, "admin", c.GetString("admin_id"), "order.confirm", "order", c.Param("id"), req); err != nil {
		a.internal(c, err)
		return
	}
	if err := tx.Commit(c); err != nil {
		a.internal(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// adminOrderStatus moves an order between two states. A refund records the money
// movement only; the space keeps its package until the admin suspends it.
func (a *App) adminOrderStatus(from, to string) gin.HandlerFunc {
	return func(c *gin.Context) {
		tag, err := a.db.Exec(c, `UPDATE orders SET status=$3 WHERE id=$1 AND status=$2`, c.Param("id"), from, to)
		if err != nil {
			a.dbErr(c, err)
			return
		}
		if tag.RowsAffected() == 0 {
			fail(c, http.StatusConflict, "status pesanan tidak sesuai")
			return
		}
		_ = a.audit(c, a.db, "admin", c.GetString("admin_id"), "order."+to, "order", c.Param("id"), nil)
		c.Status(http.StatusNoContent)
	}
}

// adminSavePackage bumps the version on edit. Orders and spaces keep the snapshot they
// were sold with, so edits never change past purchases (ADM-04).
func (a *App) adminSavePackage(c *gin.Context) {
	var req struct {
		Code         string         `json:"code" binding:"required,max=40,alphanum"`
		Name         string         `json:"name" binding:"required,max=60"`
		Price        int64          `json:"price" binding:"min=0"`
		ActiveDays   int            `json:"active_days" binding:"required,min=1,max=3650"`
		GuestLimit   *int           `json:"guest_limit" binding:"omitempty,min=1"`
		WAQuota      int            `json:"wa_quota" binding:"min=0"`
		GalleryLimit *int           `json:"gallery_limit" binding:"omitempty,min=0"`
		Features     map[string]any `json:"features"`
		Status       string         `json:"status" binding:"required,oneof=draft active retired"`
		Sort         int            `json:"sort"`
	}
	if !bind(c, &req) {
		return
	}
	if req.Features == nil {
		req.Features = map[string]any{}
	}
	args := []any{strings.ToLower(req.Code), req.Name, req.Price, req.ActiveDays, req.GuestLimit, req.WAQuota, req.GalleryLimit, req.Features, req.Status, req.Sort}
	a.adminSave(c, "package", args,
		`INSERT INTO packages (code, name, price, active_days, guest_limit, wa_quota, gallery_limit, features, status, sort)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
		`UPDATE packages SET code=$1, name=$2, price=$3, active_days=$4, guest_limit=$5, wa_quota=$6, gallery_limit=$7, features=$8,
		 status=$9, sort=$10, version=version+1, updated_at=now() WHERE id=$11 RETURNING id`)
}

var (
	hexColorKeys = []string{"primary", "bg", "text"}
	previewPath  = regexp.MustCompile(`^/(templates|uploads)/[A-Za-z0-9/_-]+\.(jpg|png|webp)$`)
)

func (a *App) adminSaveTemplate(c *gin.Context) {
	var req struct {
		Name       string            `json:"name" binding:"required,max=60"`
		EventTypes []string          `json:"event_types" binding:"required,min=1,dive,oneof=pernikahan aqiqah khitanan ulang_tahun wisuda gathering"`
		Tier       string            `json:"tier" binding:"required,oneof=standard premium"`
		Theme      map[string]string `json:"theme" binding:"required"`
		Status     string            `json:"status" binding:"required,oneof=draft published"`
	}
	if !bind(c, &req) {
		return
	}
	for _, k := range hexColorKeys {
		if !hexColor.MatchString(req.Theme[k]) {
			fail(c, http.StatusBadRequest, "warna "+k+" harus format #RRGGBB")
			return
		}
	}
	if !fontName.MatchString(req.Theme["font"]) {
		fail(c, http.StatusBadRequest, "nama font tidak valid")
		return
	}
	theme := map[string]string{"primary": req.Theme["primary"], "bg": req.Theme["bg"], "text": req.Theme["text"], "font": req.Theme["font"]}
	for _, k := range []string{"accent", "on_primary"} {
		if v := req.Theme[k]; v != "" {
			if !hexColor.MatchString(v) {
				fail(c, http.StatusBadRequest, "warna "+k+" harus format #RRGGBB")
				return
			}
			theme[k] = v
		}
	}
	if s := req.Theme["style"]; s != "" {
		if !templateStyles[s] {
			fail(c, http.StatusBadRequest, "style harus salah satu: batik, botanical, islami, retro, editorial")
			return
		}
		theme["style"] = s
	}
	if p := req.Theme["preview"]; p != "" {
		if !previewPath.MatchString(p) {
			fail(c, http.StatusBadRequest, "preview harus path gambar di situs, mis. /templates/batik.jpg")
			return
		}
		theme["preview"] = p
	}
	a.adminSave(c, "template", []any{req.Name, req.EventTypes, req.Tier, theme, req.Status},
		`INSERT INTO templates (name, event_types, tier, theme, status) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
		`UPDATE templates SET name=$1, event_types=$2, tier=$3, theme=$4, status=$5 WHERE id=$6 RETURNING id`)
}

// documentTagRe catches a full HTML document sent as a body fragment: the shell already
// owns doctype/html/head/body, so allowing them would duplicate or break the document.
var documentTagRe = regexp.MustCompile(`(?i)<\s*(!doctype|html|head|body)\b`)

// adminSaveTemplateAssets stores the per-template custom view. Empty html, css and js removes
// the override, so the template falls back to the built-in layout again.
func (a *App) adminSaveTemplateAssets(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)
	var req struct {
		HTML string `json:"html"`
		CSS  string `json:"css"`
		JS   string `json:"js"`
	}
	if !bind(c, &req) {
		return
	}
	for _, f := range []struct{ name, body string }{{"html", req.HTML}, {"css", req.CSS}, {"js", req.JS}} {
		if len(f.body) > maxTemplateAssetBytes {
			fail(c, http.StatusBadRequest, "isi "+f.name+" maksimal 128 KB")
			return
		}
	}
	// CSS and JS only run on a custom view; storing them without HTML would silently do nothing.
	if req.HTML == "" && (req.CSS != "" || req.JS != "") {
		fail(c, http.StatusBadRequest, "HTML kosong: CSS dan JS hanya dipakai bersama HTML. Kosongkan ketiganya untuk kembali ke tema bawaan")
		return
	}
	if req.HTML != "" {
		if documentTagRe.MatchString(req.HTML) {
			fail(c, http.StatusBadRequest, "HTML diisi isi body saja, tanpa tag html/head/body")
			return
		}
		if _, err := template.New("asset-check").Funcs(viewFuncs).Parse(req.HTML); err != nil {
			fail(c, http.StatusBadRequest, "HTML template tidak valid: "+err.Error())
			return
		}
	}
	id := c.Param("id")
	tx, err := a.db.Begin(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	defer tx.Rollback(c)
	var exists bool
	if err := tx.QueryRow(c, `SELECT EXISTS(SELECT 1 FROM templates WHERE id=$1)`, id).Scan(&exists); err != nil {
		a.dbErr(c, err)
		return
	}
	if !exists {
		fail(c, http.StatusNotFound, "template tidak ditemukan")
		return
	}
	action := "template.assets.save"
	if req.HTML == "" && req.CSS == "" && req.JS == "" {
		action = "template.assets.clear"
		_, err = tx.Exec(c, `DELETE FROM template_assets WHERE template_id=$1`, id)
	} else {
		_, err = tx.Exec(c, `INSERT INTO template_assets (template_id, html, css, js) VALUES ($1,$2,$3,$4)
			ON CONFLICT (template_id) DO UPDATE SET html=$2, css=$3, js=$4, updated_at=now()`, id, req.HTML, req.CSS, req.JS)
	}
	if err != nil {
		a.dbErr(c, err)
		return
	}
	meta := map[string]int{"html": len(req.HTML), "css": len(req.CSS), "js": len(req.JS)}
	if err := a.audit(c, tx, "admin", c.GetString("admin_id"), action, "template", id, meta); err != nil {
		a.internal(c, err)
		return
	}
	if err := tx.Commit(c); err != nil {
		a.internal(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (a *App) adminSavePromo(c *gin.Context) {
	var req struct {
		Code       string     `json:"code" binding:"required,max=40,alphanum"`
		Kind       string     `json:"kind" binding:"required,oneof=percent fixed"`
		Value      int64      `json:"value" binding:"required,min=1"`
		MaxUses    *int       `json:"max_uses" binding:"omitempty,min=1"`
		ValidUntil *time.Time `json:"valid_until"`
		Active     bool       `json:"active"`
	}
	if !bind(c, &req) {
		return
	}
	if req.Kind == "percent" && req.Value > 100 {
		fail(c, http.StatusBadRequest, "persen maksimal 100")
		return
	}
	a.adminSave(c, "promo", []any{strings.ToUpper(req.Code), req.Kind, req.Value, req.MaxUses, req.ValidUntil, req.Active},
		`INSERT INTO promos (code, kind, value, max_uses, valid_until, active) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
		`UPDATE promos SET code=$1, kind=$2, value=$3, max_uses=$4, valid_until=$5, active=$6 WHERE id=$7 RETURNING id`)
}

func (a *App) adminSaveFAQ(c *gin.Context) {
	var req struct {
		Question  string `json:"question" binding:"required,max=300"`
		Answer    string `json:"answer" binding:"required,max=5000"`
		Sort      int    `json:"sort"`
		Published bool   `json:"published"`
	}
	if !bind(c, &req) {
		return
	}
	a.adminSave(c, "faq", []any{req.Question, req.Answer, req.Sort, req.Published},
		`INSERT INTO faqs (question, answer, sort, published) VALUES ($1,$2,$3,$4) RETURNING id`,
		`UPDATE faqs SET question=$1, answer=$2, sort=$3, published=$4 WHERE id=$5 RETURNING id`)
}

func (a *App) adminSavePage(c *gin.Context) {
	var req struct {
		Title string `json:"title" binding:"required,max=120"`
		Body  string `json:"body" binding:"required,max=100000"`
	}
	if !bind(c, &req) {
		return
	}
	slug := c.Param("slug")
	if !slugRe.MatchString(slug) {
		fail(c, http.StatusBadRequest, "slug tidak valid")
		return
	}
	if _, err := a.db.Exec(c, `INSERT INTO pages (slug, title, body) VALUES ($1,$2,$3)
		ON CONFLICT (slug) DO UPDATE SET title=$2, body=$3, updated_at=now()`, slug, req.Title, req.Body); err != nil {
		a.dbErr(c, err)
		return
	}
	_ = a.audit(c, a.db, "admin", c.GetString("admin_id"), "page.save", "page", slug, nil)
	c.Status(http.StatusNoContent)
}

// adminSave inserts (no :id) or updates (with :id) and writes the audit entry in the same transaction.
func (a *App) adminSave(c *gin.Context, kind string, args []any, insertSQL, updateSQL string) {
	tx, err := a.db.Begin(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	defer tx.Rollback(c)
	q, action := insertSQL, kind+".create"
	if id := c.Param("id"); id != "" {
		q, action, args = updateSQL, kind+".update", append(args, id)
	}
	var id string
	if err := tx.QueryRow(c, q, args...).Scan(&id); err != nil {
		a.dbErr(c, err)
		return
	}
	if err := a.audit(c, tx, "admin", c.GetString("admin_id"), action, kind, id, args[:len(args)-boolInt(c.Param("id") != "")]); err != nil {
		a.internal(c, err)
		return
	}
	if err := tx.Commit(c); err != nil {
		a.internal(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"id": id})
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func (a *App) adminSuspend(c *gin.Context) {
	var req struct {
		Reason string `json:"reason" binding:"required,min=3,max=500"`
	}
	if !bind(c, &req) {
		return
	}
	if a.exec(c, `UPDATE spaces SET status='suspended', suspended_reason=$2, updated_at=now() WHERE id=$1 AND status<>'archived'`,
		c.Param("id"), req.Reason) {
		_ = a.audit(c, a.db, "admin", c.GetString("admin_id"), "space.suspend", "space", c.Param("id"), req)
		c.Status(http.StatusNoContent)
	}
}
