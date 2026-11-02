package app

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// randToken returns n random bytes, base64url-encoded (n=16 → 128 bit).
func randToken(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err) // crypto/rand never fails on supported platforms
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

func sha(s string) []byte {
	h := sha256.Sum256([]byte(s))
	return h[:]
}

func (a *App) sign(parts ...string) string {
	m := hmac.New(sha256.New, a.signKey)
	m.Write([]byte(strings.Join(parts, "|")))
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

// spaceQRKey is the per-space key that signs guest QR codes. Check-in devices get it
// in their offline pack so they can verify QR codes without network.
func (a *App) spaceQRKey(spaceID string) []byte {
	m := hmac.New(sha256.New, a.qrKey)
	m.Write([]byte(spaceID))
	return m.Sum(nil)
}

// qrPayload encodes a guest id with a truncated HMAC; it carries no personal data.
func (a *App) qrPayload(spaceID, guestID string) string {
	id := strings.ReplaceAll(guestID, "-", "")
	m := hmac.New(sha256.New, a.spaceQRKey(spaceID))
	m.Write([]byte(id))
	return "DTG1." + id + "." + base64.RawURLEncoding.EncodeToString(m.Sum(nil))[:16]
}

var nonDigit = regexp.MustCompile(`\D`)

// normPhone converts Indonesian numbers to 62xxxxxxxxx. Returns "" when invalid.
func normPhone(s string) string {
	d := nonDigit.ReplaceAllString(s, "")
	switch {
	case strings.HasPrefix(d, "0"):
		d = "62" + d[1:]
	case strings.HasPrefix(d, "8"):
		d = "62" + d
	}
	if len(d) < 10 || len(d) > 15 {
		return ""
	}
	return d
}

var (
	slugRe   = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$`)
	hexColor = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)
	fontName = regexp.MustCompile(`^[A-Za-z][A-Za-z ]{1,39}$`)
)

// ---- rate limiting ----

// ponytail: in-memory fixed window, single instance only; move to Redis when running >1 replica.
type limiter struct {
	mu     sync.Mutex
	window time.Time
	counts map[string]int
}

func newLimiter() *limiter { return &limiter{counts: map[string]int{}} }

func (l *limiter) allow(key string, perMinute int) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now().Truncate(time.Minute)
	if !now.Equal(l.window) {
		l.window, l.counts = now, map[string]int{}
	}
	l.counts[key]++
	return l.counts[key] <= perMinute
}

func (a *App) limit(bucket string, perMinute int) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !a.rl.allow(bucket+"|"+c.ClientIP(), perMinute) {
			fail(c, http.StatusTooManyRequests, "terlalu banyak percobaan, tunggu sebentar")
			return
		}
		c.Next()
	}
}

// ---- logging ----

func requestLog() gin.HandlerFunc {
	return func(c *gin.Context) {
		id := c.GetHeader("X-Request-ID")
		if id == "" {
			b := make([]byte, 8)
			_, _ = rand.Read(b)
			id = hex.EncodeToString(b)
		}
		c.Set("request_id", id)
		c.Header("X-Request-ID", id)
		start := time.Now()
		c.Next()
		// Path only: query strings may hold guest tokens.
		slog.Info("request", "request_id", id, "method", c.Request.Method, "path", c.Request.URL.Path,
			"status", c.Writer.Status(), "duration_ms", time.Since(start).Milliseconds())
	}
}

func (a *App) setCookie(c *gin.Context, name, value string, maxAge int) {
	http.SetCookie(c.Writer, &http.Cookie{
		Name: name, Value: value, Path: "/", MaxAge: maxAge,
		HttpOnly: true, Secure: a.cfg.CookieSecure, SameSite: http.SameSiteLaxMode,
	})
}
