// Package app holds the datengin.id HTTP API and the server-rendered guest view.
package app

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"errors"
	"html/template"
	"io/fs"
	"log/slog"
	"net/http"
	"path"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed views/*.html
var viewsFS embed.FS

type Config struct {
	Secret       string // >= 32 bytes; every key below is derived from it
	BaseURL      string // e.g. https://datengin.id, used in guest links
	UploadDir    string
	Web          fs.FS // built SPA; nil = API only
	ContactWA    string
	CookieSecure bool
	BlobToken    string // Vercel Blob read-write token; set = uploads go to Blob, not UploadDir
	BlobAPI      string // Vercel Blob API base URL
	CronSecret   string // Vercel Cron bearer secret; empty disables the maintenance endpoint
	OnVercel     bool   // trust Vercel's X-Real-Ip header for the client address
}

type App struct {
	db       *pgxpool.Pool
	cfg      Config
	phoneKey string // pgp_sym_encrypt passphrase for PII phone numbers
	hashKey  string // HMAC key for phone duplicate detection
	qrKey    []byte // master key for per-space QR signing keys
	signKey  []byte // signs PIN cookies and check-in tokens
	rl       *limiter
	views    *template.Template
	// uploadBase prefixes every URL that upload returns: "/uploads/" on disk,
	// "https://<store>.public.blob.vercel-storage.com/uploads/" on Blob.
	uploadBase string
}

func New(db *pgxpool.Pool, cfg Config) (*App, error) {
	if len(cfg.Secret) < 32 {
		return nil, errors.New("APP_SECRET must be at least 32 characters")
	}
	views, err := template.New("").Funcs(viewFuncs).ParseFS(viewsFS, "views/*.html")
	if err != nil {
		return nil, err
	}
	derive := func(label string) []byte {
		m := hmac.New(sha256.New, []byte(cfg.Secret))
		m.Write([]byte(label))
		return m.Sum(nil)
	}
	uploadBase := "/uploads/"
	if cfg.BlobToken != "" {
		// Read-write tokens look like vercel_blob_rw_<storeId>_<secret>.
		parts := strings.Split(cfg.BlobToken, "_")
		if len(parts) < 5 || parts[3] == "" {
			return nil, errors.New("BLOB_READ_WRITE_TOKEN is malformed")
		}
		store := strings.ToLower(strings.TrimPrefix(parts[3], "store_"))
		uploadBase = "https://" + store + ".public.blob.vercel-storage.com/uploads/"
	}
	return &App{
		db: db, cfg: cfg, views: views, rl: newLimiter(), uploadBase: uploadBase,
		phoneKey: hex.EncodeToString(derive("phone-enc")),
		hashKey:  hex.EncodeToString(derive("phone-hash")),
		qrKey:    derive("qr"),
		signKey:  derive("sign"),
	}, nil
}

func (a *App) Router() *gin.Engine {
	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	// Only the reverse proxy on the private Docker network may set X-Forwarded-For.
	_ = r.SetTrustedProxies([]string{"127.0.0.1", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"})
	if a.cfg.OnVercel {
		// Vercel's edge sets X-Real-Ip to the caller's address, so clients cannot spoof it.
		r.TrustedPlatform = "X-Real-Ip"
	}
	r.Use(gin.Recovery(), requestLog())
	r.MaxMultipartMemory = 16 << 20

	v1 := r.Group("/v1")
	a.publicRoutes(v1)
	a.authRoutes(v1)
	a.spaceRoutes(v1)
	a.inviteRoutes(r, v1)
	a.checkinRoutes(v1)
	a.adminRoutes(v1)
	v1.GET("/internal/maintenance", a.cronMaintenance)

	if a.cfg.BlobToken == "" {
		r.Static("/uploads", a.cfg.UploadDir)
	}
	if a.cfg.Web != nil {
		r.NoRoute(a.spa)
	}
	return r
}

// spa serves built frontend files, falling back to index.html for client routes.
func (a *App) spa(c *gin.Context) {
	if strings.HasPrefix(c.Request.URL.Path, "/v1/") {
		fail(c, http.StatusNotFound, "tidak ditemukan")
		return
	}
	p := strings.TrimPrefix(path.Clean("/"+c.Request.URL.Path), "/")
	if st, err := fs.Stat(a.cfg.Web, p); err == nil && !st.IsDir() {
		if strings.HasPrefix(p, "assets/") {
			c.Header("Cache-Control", "public, max-age=31536000, immutable")
		}
		http.ServeFileFS(c.Writer, c.Request, a.cfg.Web, p)
		return
	}
	index, err := fs.ReadFile(a.cfg.Web, "index.html")
	if err != nil {
		a.internal(c, err)
		return
	}
	c.Header("Cache-Control", "no-cache")
	c.Data(http.StatusOK, "text/html; charset=utf-8", index)
}

// ---- responses ----

func fail(c *gin.Context, code int, msg string) {
	c.AbortWithStatusJSON(code, gin.H{"error": msg})
}

// internal logs the real error and returns a generic message to the user.
func (a *App) internal(c *gin.Context, err error) {
	slog.Error("internal error", "request_id", c.GetString("request_id"), "path", c.FullPath(), "err", err)
	fail(c, http.StatusInternalServerError, "terjadi kesalahan, coba lagi")
}

// dbErr maps constraint violations to 4xx and everything else to 500.
func (a *App) dbErr(c *gin.Context, err error) {
	var pe *pgconn.PgError
	if errors.As(err, &pe) {
		switch pe.Code {
		case "23505":
			fail(c, http.StatusConflict, "data sudah ada")
			return
		case "23514", "22P02", "23503":
			fail(c, http.StatusBadRequest, "data tidak valid")
			return
		}
	}
	if errors.Is(err, pgx.ErrNoRows) {
		fail(c, http.StatusNotFound, "tidak ditemukan")
		return
	}
	a.internal(c, err)
}

func bind(c *gin.Context, v any) bool {
	if err := c.ShouldBindJSON(v); err != nil {
		fail(c, http.StatusBadRequest, "data tidak valid")
		return false
	}
	return true
}

// list writes the rows of q as a JSON array, built by Postgres.
func (a *App) list(c *gin.Context, q string, args ...any) {
	var b []byte
	if err := a.db.QueryRow(c, "SELECT coalesce(json_agg(t), '[]') FROM ("+q+") t", args...).Scan(&b); err != nil {
		a.dbErr(c, err)
		return
	}
	c.Data(http.StatusOK, "application/json", b)
}

// one writes the single row of q as a JSON object, or 404.
func (a *App) one(c *gin.Context, q string, args ...any) {
	var b []byte
	if err := a.db.QueryRow(c, "SELECT row_to_json(t) FROM ("+q+") t", args...).Scan(&b); err != nil {
		a.dbErr(c, err)
		return
	}
	c.Data(http.StatusOK, "application/json", b)
}

// exec runs a mutation scoped by the caller's WHERE clause; 0 rows = 404.
func (a *App) exec(c *gin.Context, q string, args ...any) bool {
	tag, err := a.db.Exec(c, q, args...)
	if err != nil {
		a.dbErr(c, err)
		return false
	}
	if tag.RowsAffected() == 0 {
		fail(c, http.StatusNotFound, "tidak ditemukan")
		return false
	}
	return true
}

type querier interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// audit appends to the append-only audit log. Failures are logged, never swallowed silently.
func (a *App) audit(c *gin.Context, db querier, actorType, actorID, action, targetType, targetID string, meta any) error {
	var actor any
	if actorID != "" {
		actor = actorID
	}
	if meta == nil {
		meta = map[string]any{}
	}
	_, err := db.Exec(c, `INSERT INTO audit_logs (actor_type, actor_id, action, target_type, target_id, meta) VALUES ($1,$2,$3,$4,$5,$6)`,
		actorType, actor, action, targetType, targetID, meta)
	if err != nil {
		slog.Error("audit write failed", "request_id", c.GetString("request_id"), "action", action, "err", err)
	}
	return err
}
