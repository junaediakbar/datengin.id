package app

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	qrcode "github.com/skip2/go-qrcode"
	"github.com/xuri/excelize/v2"
)

func (a *App) guestRoutes(s *gin.RouterGroup) {
	s.GET("/guests", a.listGuests)
	s.POST("/guests", a.createGuest)
	s.PUT("/guests/:gid", a.updateGuest)
	s.DELETE("/guests/:gid", a.deleteGuest)
	s.POST("/guests/bulk", a.bulkGuests)
	s.POST("/guests/import", a.importGuests)
	s.GET("/guests.xlsx", a.exportGuests)
	s.GET("/guests-qr.zip", a.exportQR)
	s.POST("/guests/:gid/sent", func(c *gin.Context) {
		if a.exec(c, `UPDATE guests SET sent_at=coalesce(sent_at, now()) WHERE space_id=$1 AND id=$2`, sp(c).ID, c.Param("gid")) {
			c.Status(http.StatusNoContent)
		}
	})
	s.GET("/guests/:gid/qr.png", func(c *gin.Context) {
		var id string
		if err := a.db.QueryRow(c, `SELECT id FROM guests WHERE space_id=$1 AND id=$2`, sp(c).ID, c.Param("gid")).Scan(&id); err != nil {
			a.dbErr(c, err)
			return
		}
		a.writeQR(c, sp(c).ID, id)
	})
}

func (a *App) writeQR(c *gin.Context, spaceID, guestID string) {
	png, err := qrcode.Encode(a.qrPayload(spaceID, guestID), qrcode.Medium, 512)
	if err != nil {
		a.internal(c, err)
		return
	}
	c.Header("Cache-Control", "private, max-age=86400")
	c.Data(http.StatusOK, "image/png", png)
}

// guestQuery returns the filtered guest listing shared by the list, Excel and QR exports.
func (a *App) guestQuery(c *gin.Context) (string, []any) {
	q := `SELECT g.id, g.name, coalesce(pgp_sym_decrypt(g.phone_enc, $2), '') AS phone, g.grp, g.category, g.vip,
		g.pax_limit, g.session_ids, g.table_name, g.token, g.source, g.sent_at, g.opened_at, g.rsvp_status, g.rsvp_pax,
		g.rsvp_session_ids, g.rsvp_virtual, g.rsvp_at,
		EXISTS(SELECT 1 FROM checkins k WHERE k.guest_id=g.id AND NOT k.practice) AS checked_in
		FROM guests g WHERE g.space_id=$1
		AND ($3='' OR g.name ILIKE '%' || $3 || '%') AND ($4='' OR g.grp=$4) AND ($5='' OR g.rsvp_status=$5)
		AND ($6='' OR ($6='yes') = (g.sent_at IS NOT NULL))
		AND ($7='' OR cardinality(g.session_ids)=0 OR $7=ANY(g.session_ids::text[]))
		ORDER BY g.vip DESC, g.name`
	return q, []any{sp(c).ID, a.phoneKey, c.Query("q"), c.Query("grp"), c.Query("rsvp"), c.Query("sent"), c.Query("session")}
}

func (a *App) listGuests(c *gin.Context) {
	q, args := a.guestQuery(c)
	a.list(c, q, args...)
}

type guestIn struct {
	Name       string   `json:"name" binding:"required,max=120"`
	Phone      string   `json:"phone" binding:"max=20"`
	Grp        string   `json:"grp" binding:"max=60"`
	Category   string   `json:"category" binding:"max=60"`
	VIP        bool     `json:"vip"`
	PaxLimit   int      `json:"pax_limit" binding:"min=1,max=20"`
	SessionIDs []string `json:"session_ids" binding:"max=20,dive,uuid"`
	TableName  string   `json:"table_name" binding:"max=40"`
}

// normalize trims fields and returns a user-facing problem, or "".
func (g *guestIn) normalize() string {
	g.Name = strings.TrimSpace(g.Name)
	if g.Name == "" {
		return "nama wajib diisi"
	}
	if g.Phone != "" {
		if g.Phone = normPhone(g.Phone); g.Phone == "" {
			return "nomor WhatsApp tidak valid"
		}
	}
	if g.SessionIDs == nil {
		g.SessionIDs = []string{}
	}
	return ""
}

type rowQuerier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// insertGuest only keeps session ids that belong to the space.
func (a *App) insertGuest(ctx context.Context, db rowQuerier, spaceID string, g guestIn, source string) (string, error) {
	var id string
	err := db.QueryRow(ctx, `INSERT INTO guests (space_id, name, phone_enc, phone_hash, grp, category, vip, pax_limit, session_ids, table_name, token, source)
		VALUES ($1, $2, CASE WHEN $3='' THEN NULL ELSE pgp_sym_encrypt($3, $4) END, CASE WHEN $3='' THEN NULL ELSE hmac($3, $5, 'sha256') END,
		$6, $7, $8, $9, ARRAY(SELECT id FROM event_sessions WHERE space_id=$1 AND id=ANY($10::uuid[])), $11, $12, $13) RETURNING id`,
		spaceID, g.Name, g.Phone, a.phoneKey, a.hashKey, g.Grp, g.Category, g.VIP, g.PaxLimit, g.SessionIDs, g.TableName,
		randToken(16), source).Scan(&id)
	return id, err
}

// guestRoom returns how many more guests the package allows (-1 = unlimited).
func (a *App) guestRoom(c *gin.Context) (int, error) {
	s := sp(c)
	if s.GuestLimit == nil {
		return -1, nil
	}
	var n int
	err := a.db.QueryRow(c, `SELECT count(*) FROM guests WHERE space_id=$1`, s.ID).Scan(&n)
	return max(*s.GuestLimit-n, 0), err
}

func (a *App) phoneTaken(c *gin.Context, phone, exceptID string) (bool, error) {
	if phone == "" {
		return false, nil
	}
	var taken bool
	err := a.db.QueryRow(c, `SELECT EXISTS(SELECT 1 FROM guests WHERE space_id=$1 AND phone_hash=hmac($2, $3, 'sha256') AND id::text<>$4)`,
		sp(c).ID, phone, a.hashKey, exceptID).Scan(&taken)
	return taken, err
}

func (a *App) createGuest(c *gin.Context) {
	var g guestIn
	if !bind(c, &g) {
		return
	}
	if msg := g.normalize(); msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	room, err := a.guestRoom(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	if room == 0 {
		fail(c, http.StatusPaymentRequired, "batas tamu paket tercapai")
		return
	}
	if taken, err := a.phoneTaken(c, g.Phone, ""); err != nil || taken {
		if err != nil {
			a.internal(c, err)
		} else {
			fail(c, http.StatusConflict, "nomor WhatsApp sudah terdaftar di daftar tamu")
		}
		return
	}
	id, err := a.insertGuest(c, a.db, sp(c).ID, g, "list")
	if err != nil {
		a.dbErr(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

func (a *App) updateGuest(c *gin.Context) {
	var g guestIn
	if !bind(c, &g) {
		return
	}
	if msg := g.normalize(); msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	if taken, err := a.phoneTaken(c, g.Phone, c.Param("gid")); err != nil || taken {
		if err != nil {
			a.internal(c, err)
		} else {
			fail(c, http.StatusConflict, "nomor WhatsApp sudah terdaftar di daftar tamu")
		}
		return
	}
	if a.exec(c, `UPDATE guests SET name=$3, phone_enc=CASE WHEN $4='' THEN NULL ELSE pgp_sym_encrypt($4, $5) END,
		phone_hash=CASE WHEN $4='' THEN NULL ELSE hmac($4, $6, 'sha256') END, grp=$7, category=$8, vip=$9, pax_limit=$10,
		session_ids=ARRAY(SELECT id FROM event_sessions WHERE space_id=$1 AND id=ANY($11::uuid[])), table_name=$12
		WHERE space_id=$1 AND id=$2`,
		sp(c).ID, c.Param("gid"), g.Name, g.Phone, a.phoneKey, a.hashKey, g.Grp, g.Category, g.VIP, g.PaxLimit, g.SessionIDs, g.TableName) {
		c.Status(http.StatusNoContent)
	}
}

func (a *App) deleteGuest(c *gin.Context) {
	if a.exec(c, `DELETE FROM guests WHERE space_id=$1 AND id=$2`, sp(c).ID, c.Param("gid")) {
		c.Status(http.StatusNoContent)
	}
}

// bulkGuests applies one change to many guests (GST-03). Nil fields are left unchanged.
func (a *App) bulkGuests(c *gin.Context) {
	var req struct {
		IDs    []string `json:"ids" binding:"required,min=1,max=5000,dive,uuid"`
		Delete bool     `json:"delete"`
		Set    struct {
			Grp        *string   `json:"grp" binding:"omitempty,max=60"`
			Category   *string   `json:"category" binding:"omitempty,max=60"`
			VIP        *bool     `json:"vip"`
			PaxLimit   *int      `json:"pax_limit" binding:"omitempty,min=1,max=20"`
			TableName  *string   `json:"table_name" binding:"omitempty,max=40"`
			SessionIDs *[]string `json:"session_ids" binding:"omitempty,max=20,dive,uuid"`
		} `json:"set"`
	}
	if !bind(c, &req) {
		return
	}
	var err error
	if req.Delete {
		_, err = a.db.Exec(c, `DELETE FROM guests WHERE space_id=$1 AND id=ANY($2::uuid[])`, sp(c).ID, req.IDs)
	} else {
		s := req.Set
		_, err = a.db.Exec(c, `UPDATE guests SET grp=coalesce($3, grp), category=coalesce($4, category), vip=coalesce($5, vip),
			pax_limit=coalesce($6, pax_limit), table_name=coalesce($7, table_name),
			session_ids=CASE WHEN $8::uuid[] IS NULL THEN session_ids ELSE ARRAY(SELECT id FROM event_sessions WHERE space_id=$1 AND id=ANY($8::uuid[])) END
			WHERE space_id=$1 AND id=ANY($2::uuid[])`, sp(c).ID, req.IDs, s.Grp, s.Category, s.VIP, s.PaxLimit, s.TableName, s.SessionIDs)
	}
	if err != nil {
		a.dbErr(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// ---- import ----

type importErr struct {
	Row     int    `json:"row"`
	Message string `json:"message"`
}

var headerAliases = map[string]string{
	"nama": "name", "name": "name", "nomor": "phone", "no": "phone", "whatsapp": "phone", "wa": "phone", "hp": "phone", "phone": "phone",
	"grup": "grp", "group": "grp", "kategori": "category", "category": "category", "vip": "vip", "pax": "pax", "jumlah": "pax",
	"sesi": "session", "session": "session", "meja": "table", "table": "table",
}

var headerClean = regexp.MustCompile(`[^a-z]`)

func readSheet(name string, r io.Reader) ([][]string, error) {
	if strings.HasSuffix(strings.ToLower(name), ".csv") {
		cr := csv.NewReader(r)
		cr.FieldsPerRecord = -1
		cr.LazyQuotes = true
		return cr.ReadAll()
	}
	f, err := excelize.OpenReader(r)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return f.GetRows(f.GetSheetName(0))
}

// importGuests parses Excel/CSV, reports row errors and duplicate numbers, and inserts
// valid rows unless dry_run=1 (GST-02).
func (a *App) importGuests(c *gin.Context) {
	fh, err := c.FormFile("file")
	if err != nil || fh.Size > 5<<20 {
		fail(c, http.StatusBadRequest, "unggah berkas .xlsx atau .csv maksimal 5 MB")
		return
	}
	f, err := fh.Open()
	if err != nil {
		a.internal(c, err)
		return
	}
	defer f.Close()
	rows, err := readSheet(fh.Filename, f)
	if err != nil || len(rows) < 2 {
		fail(c, http.StatusBadRequest, "berkas tidak bisa dibaca atau kosong")
		return
	}
	if len(rows) > 5001 {
		fail(c, http.StatusBadRequest, "maksimal 5.000 baris per impor")
		return
	}
	cols := map[string]int{}
	for i, h := range rows[0] {
		if k, ok := headerAliases[headerClean.ReplaceAllString(strings.ToLower(h), "")]; ok {
			cols[k] = i
		}
	}
	if _, ok := cols["name"]; !ok {
		fail(c, http.StatusBadRequest, "kolom 'nama' tidak ditemukan di baris pertama")
		return
	}
	sessions := map[string]string{} // lowercased name -> id
	srows, err := a.db.Query(c, `SELECT lower(name), id::text FROM event_sessions WHERE space_id=$1`, sp(c).ID)
	if err != nil {
		a.internal(c, err)
		return
	}
	for srows.Next() {
		var n, id string
		if err := srows.Scan(&n, &id); err != nil {
			a.internal(c, err)
			return
		}
		sessions[n] = id
	}
	if srows.Err() != nil {
		a.internal(c, srows.Err())
		return
	}

	cell := func(r []string, k string) string {
		if i, ok := cols[k]; ok && i < len(r) {
			return strings.TrimSpace(r[i])
		}
		return ""
	}
	var errs []importErr
	var valid []guestIn
	var validRows []int
	seen := map[string]int{}
	for i, r := range rows[1:] {
		rowNo := i + 2
		g := guestIn{Name: cell(r, "name"), Phone: cell(r, "phone"), Grp: cell(r, "grp"), Category: cell(r, "category"),
			TableName: cell(r, "table"), PaxLimit: 1}
		if g.Name == "" && g.Phone == "" {
			continue // blank line
		}
		if p := cell(r, "pax"); p != "" {
			n, err := strconv.Atoi(p)
			if err != nil || n < 1 || n > 20 {
				errs = append(errs, importErr{rowNo, "pax harus angka 1-20"})
				continue
			}
			g.PaxLimit = n
		}
		v := strings.ToLower(cell(r, "vip"))
		g.VIP = v == "ya" || v == "yes" || v == "y" || v == "1" || v == "true"
		if s := cell(r, "session"); s != "" {
			for _, name := range strings.Split(s, ",") {
				id, ok := sessions[strings.ToLower(strings.TrimSpace(name))]
				if !ok {
					errs = append(errs, importErr{rowNo, fmt.Sprintf("sesi %q tidak ditemukan", strings.TrimSpace(name))})
					goto next
				}
				g.SessionIDs = append(g.SessionIDs, id)
			}
		}
		if len(g.Name) > 120 || len(g.Grp) > 60 || len(g.Category) > 60 || len(g.TableName) > 40 {
			errs = append(errs, importErr{rowNo, "isi kolom terlalu panjang"})
			continue
		}
		if msg := g.normalize(); msg != "" {
			errs = append(errs, importErr{rowNo, msg})
			continue
		}
		if g.Phone != "" {
			if prev, dup := seen[g.Phone]; dup {
				errs = append(errs, importErr{rowNo, fmt.Sprintf("nomor sama dengan baris %d", prev)})
				continue
			}
			seen[g.Phone] = rowNo
		}
		valid = append(valid, g)
		validRows = append(validRows, rowNo)
	next:
	}

	// Numbers already in this space's guest list.
	phones := make([]string, 0, len(seen))
	for p := range seen {
		phones = append(phones, p)
	}
	existing := map[string]bool{}
	erows, err := a.db.Query(c, `SELECT p FROM unnest($1::text[]) p
		WHERE hmac(p, $2, 'sha256') IN (SELECT phone_hash FROM guests WHERE space_id=$3 AND phone_hash IS NOT NULL)`, phones, a.hashKey, sp(c).ID)
	if err != nil {
		a.internal(c, err)
		return
	}
	for erows.Next() {
		var p string
		if err := erows.Scan(&p); err != nil {
			a.internal(c, err)
			return
		}
		existing[p] = true
	}
	if erows.Err() != nil {
		a.internal(c, erows.Err())
		return
	}
	var final []guestIn
	for i, g := range valid {
		if existing[g.Phone] {
			errs = append(errs, importErr{validRows[i], "nomor sudah ada di daftar tamu"})
			continue
		}
		final = append(final, g)
	}
	room, err := a.guestRoom(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	if room >= 0 && len(final) > room {
		errs = append(errs, importErr{0, fmt.Sprintf("batas paket: hanya %d tamu lagi yang bisa ditambahkan", room)})
		final = final[:room]
	}
	if errs == nil {
		errs = []importErr{}
	}
	if c.Query("dry_run") == "1" {
		c.JSON(http.StatusOK, gin.H{"valid": len(final), "errors": errs})
		return
	}
	tx, err := a.db.Begin(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	defer tx.Rollback(c)
	for _, g := range final {
		if _, err := a.insertGuest(c, tx, sp(c).ID, g, "list"); err != nil {
			a.dbErr(c, err)
			return
		}
	}
	if err := tx.Commit(c); err != nil {
		a.internal(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"imported": len(final), "errors": errs})
}

// ---- exports ----

type guestRow struct {
	ID, Name, Phone, Grp, Category, Table, Token, RSVP string
	VIP, CheckedIn                                     bool
	PaxLimit, RSVPPax                                  int
	SentAt, OpenedAt                                   *time.Time
}

func (a *App) filteredGuests(c *gin.Context) ([]guestRow, error) {
	q, args := a.guestQuery(c)
	rows, err := a.db.Query(c, `SELECT id::text, name, phone, grp, category, table_name, token, rsvp_status, vip, checked_in,
		pax_limit, rsvp_pax, sent_at, opened_at FROM (`+q+`) t`, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (guestRow, error) {
		var g guestRow
		err := r.Scan(&g.ID, &g.Name, &g.Phone, &g.Grp, &g.Category, &g.Table, &g.Token, &g.RSVP, &g.VIP, &g.CheckedIn,
			&g.PaxLimit, &g.RSVPPax, &g.SentAt, &g.OpenedAt)
		return g, err
	})
}

func (a *App) spaceSlug(c *gin.Context) (string, error) {
	var slug string
	err := a.db.QueryRow(c, `SELECT slug FROM spaces WHERE id=$1`, sp(c).ID).Scan(&slug)
	return slug, err
}

func (a *App) guestLink(slug, token string) string {
	return a.cfg.BaseURL + "/u/" + slug + "?t=" + token
}

func fmtTime(t *time.Time) string {
	if t == nil {
		return ""
	}
	return t.In(wib).Format("2006-01-02 15:04")
}

var wib = time.FixedZone("WIB", 7*3600)

func (a *App) exportGuests(c *gin.Context) {
	guests, err := a.filteredGuests(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	slug, err := a.spaceSlug(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	header := []any{"Nama", "Nomor", "Grup", "Kategori", "VIP", "Pax", "Meja", "Terkirim", "Dibuka", "RSVP", "Pax RSVP", "Hadir", "Tautan"}
	data := [][]any{header}
	for _, g := range guests {
		data = append(data, []any{g.Name, g.Phone, g.Grp, g.Category, g.VIP, g.PaxLimit, g.Table, fmtTime(g.SentAt), fmtTime(g.OpenedAt),
			g.RSVP, g.RSVPPax, g.CheckedIn, a.guestLink(slug, g.Token)})
	}
	a.sendXLSX(c, "tamu-"+slug+".xlsx", data)
}

func (a *App) exportGifts(c *gin.Context) {
	rows, err := a.db.Query(c, `SELECT name, method, coalesce(amount,0), note, created_at FROM gifts WHERE space_id=$1 ORDER BY created_at`, sp(c).ID)
	if err != nil {
		a.internal(c, err)
		return
	}
	data := [][]any{{"Nama", "Metode", "Nominal", "Catatan", "Waktu"}}
	for rows.Next() {
		var name, method, note string
		var amount int64
		var at time.Time
		if err := rows.Scan(&name, &method, &amount, &note, &at); err != nil {
			a.internal(c, err)
			return
		}
		data = append(data, []any{name, method, amount, note, fmtTime(&at)})
	}
	if rows.Err() != nil {
		a.internal(c, rows.Err())
		return
	}
	a.sendXLSX(c, "hadiah.xlsx", data)
}

func (a *App) sendXLSX(c *gin.Context, filename string, data [][]any) {
	f := excelize.NewFile()
	defer f.Close()
	sheet := f.GetSheetName(0)
	for i, row := range data {
		cellRef, _ := excelize.CoordinatesToCellName(1, i+1)
		if err := f.SetSheetRow(sheet, cellRef, &row); err != nil {
			a.internal(c, err)
			return
		}
	}
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		a.internal(c, err)
		return
	}
	c.Header("Content-Disposition", `attachment; filename="`+filename+`"`)
	c.Data(http.StatusOK, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buf.Bytes())
}

var unsafeName = regexp.MustCompile(`[^A-Za-z0-9 _-]`)

func (a *App) exportQR(c *gin.Context) {
	guests, err := a.filteredGuests(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, g := range guests {
		png, err := qrcode.Encode(a.qrPayload(sp(c).ID, g.ID), qrcode.Medium, 512)
		if err != nil {
			a.internal(c, err)
			return
		}
		w, err := zw.Create(strings.TrimSpace(unsafeName.ReplaceAllString(g.Name, "")) + "-" + g.ID[:8] + ".png")
		if err != nil {
			a.internal(c, err)
			return
		}
		if _, err := w.Write(png); err != nil {
			a.internal(c, err)
			return
		}
	}
	if err := zw.Close(); err != nil {
		a.internal(c, err)
		return
	}
	c.Header("Content-Disposition", `attachment; filename="qr-tamu.zip"`)
	c.Data(http.StatusOK, "application/zip", buf.Bytes())
}
