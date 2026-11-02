package app

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pquerna/otp/totp"
	qrcode "github.com/skip2/go-qrcode"
	"golang.org/x/crypto/bcrypt"
)

const (
	userCookie  = "dtg_s"
	adminCookie = "dtg_a"
	userTTL     = 30 * 24 * time.Hour
	adminTTL    = 12 * time.Hour
)

func hashPassword(p string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(p), bcrypt.DefaultCost)
	return string(b), err
}

func checkPassword(hash, p string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(p)) == nil
}

func (a *App) authRoutes(v1 *gin.RouterGroup) {
	auth := v1.Group("/auth", a.limit("auth", 20))
	auth.POST("/register", a.register)
	auth.POST("/login", a.login)
	auth.POST("/logout", a.logout)

	me := v1.Group("/me", a.requireUser)
	me.GET("", a.getMe)
	me.PUT("", a.updateMe)
	me.PUT("/password", a.changePassword)
	me.GET("/orders", a.myOrders)
	me.GET("/orders/:oid", a.myOrder)

	adm := v1.Group("/admin/auth", a.limit("admin-auth", 10))
	adm.POST("/login", a.adminLogin)
	adm.POST("/logout", a.adminLogout)
}

func (a *App) newSession(c *gin.Context, col, id, cookie string, ttl time.Duration) error {
	tok := randToken(32)
	_, err := a.db.Exec(c, `INSERT INTO sessions (token_hash, `+col+`, mfa_ok, expires_at) VALUES ($1,$2,$3,$4)`,
		sha(tok), id, col == "admin_id", time.Now().Add(ttl))
	if err != nil {
		return err
	}
	a.setCookie(c, cookie, tok, int(ttl.Seconds()))
	return nil
}

func (a *App) dropSession(c *gin.Context, cookie string) {
	if tok, err := c.Cookie(cookie); err == nil {
		if _, err := a.db.Exec(c, `DELETE FROM sessions WHERE token_hash=$1`, sha(tok)); err != nil {
			a.internal(c, err)
			return
		}
	}
	a.setCookie(c, cookie, "", -1)
	c.Status(http.StatusNoContent)
}

// requireUser resolves the client session; disabled accounts are rejected.
func (a *App) requireUser(c *gin.Context) {
	id, ok := a.sessionUser(c)
	if !ok {
		fail(c, http.StatusUnauthorized, "silakan masuk")
		return
	}
	c.Set("user_id", id)
	c.Next()
}

func (a *App) sessionUser(c *gin.Context) (string, bool) {
	tok, err := c.Cookie(userCookie)
	if err != nil {
		return "", false
	}
	var id string
	err = a.db.QueryRow(c, `SELECT u.id FROM sessions s JOIN users u ON u.id=s.user_id
		WHERE s.token_hash=$1 AND s.expires_at>now() AND u.disabled_at IS NULL`, sha(tok)).Scan(&id)
	return id, err == nil
}

// requireAdmin only accepts admin sessions that passed TOTP.
func (a *App) requireAdmin(c *gin.Context) {
	tok, err := c.Cookie(adminCookie)
	if err != nil {
		fail(c, http.StatusUnauthorized, "silakan masuk")
		return
	}
	var id string
	err = a.db.QueryRow(c, `SELECT admin_id FROM sessions WHERE token_hash=$1 AND admin_id IS NOT NULL
		AND mfa_ok AND expires_at>now()`, sha(tok)).Scan(&id)
	if err != nil {
		fail(c, http.StatusUnauthorized, "silakan masuk")
		return
	}
	c.Set("admin_id", id)
	c.Next()
}

type credentials struct {
	Email    string `json:"email" binding:"required,email,max=200"`
	Password string `json:"password" binding:"required,min=8,max=128"`
}

func (a *App) register(c *gin.Context) {
	var req struct {
		credentials
		Name string `json:"name" binding:"required,min=2,max=100"`
	}
	if !bind(c, &req) {
		return
	}
	hash, err := hashPassword(req.Password)
	if err != nil {
		a.internal(c, err)
		return
	}
	var id string
	err = a.db.QueryRow(c, `INSERT INTO users (email, password_hash, name) VALUES ($1,$2,$3) RETURNING id`,
		strings.ToLower(req.Email), hash, strings.TrimSpace(req.Name)).Scan(&id)
	if err != nil {
		a.dbErr(c, err)
		return
	}
	if err := a.newSession(c, "user_id", id, userCookie, userTTL); err != nil {
		a.internal(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

func (a *App) login(c *gin.Context) {
	var req credentials
	if !bind(c, &req) {
		return
	}
	var id, hash string
	err := a.db.QueryRow(c, `SELECT id, password_hash FROM users WHERE email=$1 AND disabled_at IS NULL`,
		strings.ToLower(req.Email)).Scan(&id, &hash)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		a.internal(c, err)
		return
	}
	if err != nil || !checkPassword(hash, req.Password) {
		fail(c, http.StatusUnauthorized, "email atau kata sandi salah")
		return
	}
	if err := a.newSession(c, "user_id", id, userCookie, userTTL); err != nil {
		a.internal(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"id": id})
}

func (a *App) logout(c *gin.Context) { a.dropSession(c, userCookie) }

func (a *App) getMe(c *gin.Context) {
	a.one(c, `SELECT id, email, name, coalesce(pgp_sym_decrypt(phone_enc, $2), '') AS phone, created_at
		FROM users WHERE id=$1`, c.GetString("user_id"), a.phoneKey)
}

func (a *App) updateMe(c *gin.Context) {
	var req struct {
		Name  string `json:"name" binding:"required,min=2,max=100"`
		Phone string `json:"phone" binding:"max=20"`
	}
	if !bind(c, &req) {
		return
	}
	phone := normPhone(req.Phone)
	if req.Phone != "" && phone == "" {
		fail(c, http.StatusBadRequest, "nomor WhatsApp tidak valid")
		return
	}
	// ACC-02 asks for OTP on number change; needs an SMS/WA/email channel (not configured yet).
	if a.exec(c, `UPDATE users SET name=$2, phone_enc=CASE WHEN $3='' THEN NULL ELSE pgp_sym_encrypt($3, $4) END WHERE id=$1`,
		c.GetString("user_id"), strings.TrimSpace(req.Name), phone, a.phoneKey) {
		c.Status(http.StatusNoContent)
	}
}

func (a *App) changePassword(c *gin.Context) {
	var req struct {
		Old string `json:"old" binding:"required"`
		New string `json:"new" binding:"required,min=8,max=128"`
	}
	if !bind(c, &req) {
		return
	}
	uid := c.GetString("user_id")
	if !a.verifyUserPassword(c, uid, req.Old) {
		return
	}
	hash, err := hashPassword(req.New)
	if err != nil {
		a.internal(c, err)
		return
	}
	if a.exec(c, `UPDATE users SET password_hash=$2 WHERE id=$1`, uid, hash) {
		c.Status(http.StatusNoContent)
	}
}

// verifyUserPassword re-authenticates for sensitive changes; writes the error response itself.
func (a *App) verifyUserPassword(c *gin.Context, uid, password string) bool {
	var hash string
	if err := a.db.QueryRow(c, `SELECT password_hash FROM users WHERE id=$1`, uid).Scan(&hash); err != nil {
		a.internal(c, err)
		return false
	}
	if !checkPassword(hash, password) {
		fail(c, http.StatusForbidden, "kata sandi salah")
		return false
	}
	return true
}

func (a *App) myOrders(c *gin.Context) {
	a.list(c, `SELECT o.id, o.number, o.kind, o.package->>'name' AS package_name, o.total, o.status, o.created_at, o.paid_at,
		s.title AS space_title FROM orders o JOIN spaces s ON s.id=o.space_id WHERE o.user_id=$1 ORDER BY o.created_at DESC`,
		c.GetString("user_id"))
}

func (a *App) myOrder(c *gin.Context) {
	a.one(c, `SELECT o.*, s.title AS space_title, u.name AS user_name, u.email AS user_email
		FROM orders o JOIN spaces s ON s.id=o.space_id JOIN users u ON u.id=o.user_id
		WHERE o.id=$2 AND o.user_id=$1`, c.GetString("user_id"), c.Param("oid"))
}

// ---- admin ----

// adminLogin always requires TOTP. On first login the secret is created and returned
// for enrollment; the session is only issued once a valid code is supplied.
func (a *App) adminLogin(c *gin.Context) {
	var req struct {
		credentials
		Code string `json:"code" binding:"max=10"`
	}
	if !bind(c, &req) {
		return
	}
	var id, hash string
	var secret *string
	var enabled bool
	err := a.db.QueryRow(c, `SELECT id, password_hash, totp_secret, totp_enabled FROM admins WHERE email=$1`,
		strings.ToLower(req.Email)).Scan(&id, &hash, &secret, &enabled)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		a.internal(c, err)
		return
	}
	if err != nil || !checkPassword(hash, req.Password) {
		fail(c, http.StatusUnauthorized, "email atau kata sandi salah")
		return
	}
	if secret == nil {
		key, err := totp.Generate(totp.GenerateOpts{Issuer: "datengin.id", AccountName: req.Email})
		if err != nil {
			a.internal(c, err)
			return
		}
		s := key.Secret()
		if _, err := a.db.Exec(c, `UPDATE admins SET totp_secret=$2 WHERE id=$1`, id, s); err != nil {
			a.internal(c, err)
			return
		}
		secret = &s
	}
	if req.Code != "" && !totp.Validate(req.Code, *secret) {
		fail(c, http.StatusUnauthorized, "kode 2FA salah")
		return
	}
	if req.Code == "" {
		if enabled {
			fail(c, http.StatusUnauthorized, "kode 2FA diperlukan")
			return
		}
		png, err := qrcode.Encode("otpauth://totp/datengin.id:"+req.Email+"?secret="+*secret+"&issuer=datengin.id", qrcode.Medium, 256)
		if err != nil {
			a.internal(c, err)
			return
		}
		c.JSON(http.StatusAccepted, gin.H{"enroll": true, "secret": *secret,
			"qr": "data:image/png;base64," + base64.StdEncoding.EncodeToString(png)})
		return
	}
	if !enabled {
		if _, err := a.db.Exec(c, `UPDATE admins SET totp_enabled=true WHERE id=$1`, id); err != nil {
			a.internal(c, err)
			return
		}
	}
	if err := a.newSession(c, "admin_id", id, adminCookie, adminTTL); err != nil {
		a.internal(c, err)
		return
	}
	_ = a.audit(c, a.db, "admin", id, "admin.login", "admin", id, nil)
	c.JSON(http.StatusOK, gin.H{"id": id})
}

func (a *App) adminLogout(c *gin.Context) { a.dropSession(c, adminCookie) }

// EnsureAdmin creates the bootstrap admin if that email does not exist yet.
func EnsureAdmin(ctx context.Context, db *pgxpool.Pool, email, password string) error {
	if email == "" || len(password) < 12 {
		return errors.New("ADMIN_EMAIL and ADMIN_PASSWORD (min 12 chars) are required")
	}
	hash, err := hashPassword(password)
	if err != nil {
		return err
	}
	_, err = db.Exec(ctx, `INSERT INTO admins (email, password_hash) VALUES ($1,$2) ON CONFLICT (email) DO NOTHING`,
		strings.ToLower(email), hash)
	return err
}
