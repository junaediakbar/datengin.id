package app

import (
	"crypto/subtle"
	"encoding/hex"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

// Check-in staff have no account: the space's check-in link plus a 6-digit PIN yields a
// bearer token valid for 3 days. Changing the PIN revokes every token (EVT-01).
func (a *App) checkinRoutes(v1 *gin.RouterGroup) {
	g := v1.Group("/checkin/:key")
	g.POST("/login", a.limit("checkin-login", 10), a.checkinLogin)
	auth := g.Group("", a.checkinAuth)
	auth.GET("/pack", a.checkinPack)
	auth.POST("/sync", a.checkinSync)
}

func (a *App) checkinToken(spaceID, pinHash string, exp int64) string {
	e := strconv.FormatInt(exp, 10)
	return e + "." + a.sign("checkin", spaceID, e, pinHash)
}

func (a *App) checkinSpace(c *gin.Context) (id, title, pinHash string, ok bool) {
	var ph *string
	var pkg []byte
	err := a.db.QueryRow(c, `SELECT id::text, title, checkin_pin_hash, package FROM spaces WHERE checkin_key=$1
		AND status IN ('draft','published','finished') AND active_until>now()`, c.Param("key")).Scan(&id, &title, &ph, &pkg)
	if err != nil || ph == nil || !features(pkg)["checkin"] {
		fail(c, http.StatusNotFound, "tautan check-in tidak aktif")
		return "", "", "", false
	}
	return id, title, *ph, true
}

func (a *App) checkinLogin(c *gin.Context) {
	var req struct {
		Pin string `json:"pin" binding:"required,len=6,numeric"`
	}
	if !bind(c, &req) {
		return
	}
	id, title, ph, ok := a.checkinSpace(c)
	if !ok {
		return
	}
	if !checkPassword(ph, req.Pin) {
		fail(c, http.StatusUnauthorized, "PIN salah")
		return
	}
	exp := time.Now().Add(72 * time.Hour).Unix()
	c.JSON(http.StatusOK, gin.H{"token": a.checkinToken(id, ph, exp), "title": title})
}

func (a *App) checkinAuth(c *gin.Context) {
	id, title, ph, ok := a.checkinSpace(c)
	if !ok {
		return
	}
	tok := strings.TrimPrefix(c.GetHeader("Authorization"), "Bearer ")
	e, _, _ := strings.Cut(tok, ".")
	exp, err := strconv.ParseInt(e, 10, 64)
	if err != nil || exp < time.Now().Unix() ||
		subtle.ConstantTimeCompare([]byte(tok), []byte(a.checkinToken(id, ph, exp))) != 1 {
		fail(c, http.StatusUnauthorized, "sesi petugas berakhir, masukkan PIN lagi")
		return
	}
	c.Set("checkin_space", id)
	c.Set("checkin_title", title)
	c.Next()
}

// checkinPack is everything a device needs to work offline: the QR verification key
// and the guest list (names are needed for search and on-site lookup, EVT-03).
func (a *App) checkinPack(c *gin.Context) {
	id := c.GetString("checkin_space")
	var guests, sessions []byte
	err := a.db.QueryRow(c, `SELECT
		(SELECT coalesce(json_agg(json_build_object('id', replace(g.id::text,'-',''), 'name', g.name, 'grp', g.grp, 'vip', g.vip,
		  'pax_limit', g.pax_limit, 'rsvp', g.rsvp_status, 'rsvp_pax', g.rsvp_pax, 'table', g.table_name,
		  'checked', EXISTS(SELECT 1 FROM checkins k WHERE k.guest_id=g.id AND NOT k.practice)) ORDER BY g.name), '[]')
		 FROM guests g WHERE g.space_id=$1),
		(SELECT coalesce(json_agg(json_build_object('id', e.id, 'name', e.name, 'starts_at', e.starts_at) ORDER BY e.starts_at), '[]')
		 FROM event_sessions e WHERE e.space_id=$1)`, id).Scan(&guests, &sessions)
	if err != nil {
		a.internal(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"title": c.GetString("checkin_title"), "key": hex.EncodeToString(a.spaceQRKey(id)),
		"guests": rawJSON(guests), "sessions": rawJSON(sessions), "at": time.Now().UTC(),
	})
}

type rawJSON []byte

func (r rawJSON) MarshalJSON() ([]byte, error) { return r, nil }

type syncItem struct {
	ClientID  string    `json:"client_id" binding:"required,uuid"`
	GuestID   string    `json:"guest_id" binding:"omitempty,hexadecimal,len=32"`
	Walkin    *struct {
		Name string `json:"name" binding:"required,max=120"`
	} `json:"walkin"`
	Pax       int       `json:"pax" binding:"min=1,max=50"`
	Practice  bool      `json:"practice"`
	Device    string    `json:"device" binding:"max=60"`
	ScannedAt time.Time `json:"scanned_at" binding:"required"`
}

type syncResult struct {
	ClientID  string `json:"client_id"`
	GuestID   string `json:"guest_id,omitempty"`
	Duplicate bool   `json:"duplicate"`
	Error     string `json:"error,omitempty"`
}

// checkinSync stores queued scans. client_id makes retries idempotent; a second real
// check-in of the same guest is kept but flagged duplicate, so nothing is lost (EVT-02).
// Practice scans are stored with practice=true and excluded from reports (EVT-04).
func (a *App) checkinSync(c *gin.Context) {
	var req struct {
		Items []syncItem `json:"items" binding:"max=1000,dive"`
	}
	if !bind(c, &req) {
		return
	}
	spaceID := c.GetString("checkin_space")
	results := make([]syncResult, 0, len(req.Items))
	for _, it := range req.Items {
		r := syncResult{ClientID: it.ClientID}
		tx, err := a.db.Begin(c)
		if err != nil {
			a.internal(c, err)
			return
		}
		guestID := it.GuestID
		switch {
		case it.Walkin != nil && !it.Practice:
			// On-site registration; client_id doubles as the walk-in guest's idempotency key.
			err = tx.QueryRow(c, `SELECT replace(guest_id::text,'-','') FROM checkins WHERE client_id=$1`, it.ClientID).Scan(&guestID)
			if err != nil {
				var id string
				id, err = a.insertGuest(c, tx, spaceID, guestIn{Name: strings.TrimSpace(it.Walkin.Name), PaxLimit: min(it.Pax, 20), SessionIDs: []string{}}, "walkin")
				guestID = strings.ReplaceAll(id, "-", "")
			}
		case it.Walkin != nil: // practice walk-in: nothing to keep
			guestID = ""
		case guestID == "":
			r.Error = "data tidak lengkap"
		}
		if err == nil && r.Error == "" && guestID != "" {
			var inserted, dup bool
			err = tx.QueryRow(c, `WITH g AS (SELECT id FROM guests WHERE id=$2::uuid AND space_id=$1),
				prior AS (SELECT EXISTS(SELECT 1 FROM checkins k, g WHERE k.guest_id=g.id AND k.practice=$4 AND k.client_id<>$3)),
				ins AS (INSERT INTO checkins (space_id, guest_id, client_id, pax, practice, duplicate, device, scanned_at)
				  SELECT $1, g.id, $3, $5, $4, (SELECT * FROM prior), $6, $7 FROM g ON CONFLICT (client_id) DO NOTHING RETURNING duplicate)
				SELECT EXISTS(SELECT 1 FROM g), coalesce((SELECT duplicate FROM ins), (SELECT duplicate FROM checkins WHERE client_id=$3), false)`,
				spaceID, guestID, it.ClientID, it.Practice, it.Pax, it.Device, it.ScannedAt).Scan(&inserted, &dup)
			if err == nil && !inserted {
				r.Error = "tamu tidak ditemukan"
			}
			r.GuestID, r.Duplicate = guestID, dup
		}
		if err != nil {
			_ = tx.Rollback(c)
			a.dbErr(c, err)
			return
		}
		if err := tx.Commit(c); err != nil {
			a.internal(c, err)
			return
		}
		results = append(results, r)
	}
	var checked []byte
	if err := a.db.QueryRow(c, `SELECT coalesce(json_agg(DISTINCT replace(guest_id::text,'-','')), '[]') FROM checkins
		WHERE space_id=$1 AND NOT practice`, spaceID).Scan(&checked); err != nil {
		a.internal(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"results": results, "checked": rawJSON(checked)})
}
