package app

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

type quote struct {
	Kind        string         `json:"kind"`
	PackageCode string         `json:"package_code"`
	Package     map[string]any `json:"-"`
	Subtotal    int64          `json:"subtotal"`
	Discount    int64          `json:"discount"`
	Total       int64          `json:"total"`
	PromoCode   string         `json:"promo_code,omitempty"`
}

// computeQuote prices a purchase or upgrade for the space in c. User-facing problems are
// returned as messages; err is only set for internal failures.
func (a *App) computeQuote(c *gin.Context, db pgx.Tx, pkgCode, promoCode string) (q quote, msg string, err error) {
	s := sp(c)
	var price int64
	err = db.QueryRow(c, `SELECT price, to_jsonb(p) FROM packages p WHERE code=$1 AND status='active' AND price>0`, pkgCode).
		Scan(&price, &q.Package)
	if errors.Is(err, pgx.ErrNoRows) {
		return q, "paket tidak tersedia", nil
	}
	if err != nil {
		return q, "", err
	}
	q.PackageCode, q.Kind, q.Subtotal = pkgCode, "new", price
	if s.Paid {
		// PAY-04: upgrade pays the difference against the price paid for the current package.
		if price <= s.Price {
			return q, "pilih paket yang lebih tinggi dari paket saat ini", nil
		}
		q.Kind, q.Subtotal = "upgrade", price-s.Price
	}
	if promoCode = strings.ToUpper(strings.TrimSpace(promoCode)); promoCode != "" {
		var kind string
		var value int64
		err = db.QueryRow(c, `SELECT kind, value FROM promos WHERE code=$1 AND active
			AND (valid_until IS NULL OR valid_until>now()) AND (max_uses IS NULL OR used<max_uses)`, promoCode).Scan(&kind, &value)
		if errors.Is(err, pgx.ErrNoRows) {
			return q, "kode promo tidak berlaku", nil
		}
		if err != nil {
			return q, "", err
		}
		q.PromoCode, q.Discount = promoCode, value
		if kind == "percent" {
			q.Discount = q.Subtotal * min(value, 100) / 100
		}
		q.Discount = min(q.Discount, q.Subtotal)
	}
	q.Total = q.Subtotal - q.Discount
	return q, "", nil
}

type orderReq struct {
	PackageCode string `json:"package_code" binding:"required,max=40"`
	PromoCode   string `json:"promo_code" binding:"max=40"`
}

func (a *App) quoteOrder(c *gin.Context) {
	var req orderReq
	if !bind(c, &req) {
		return
	}
	tx, err := a.db.Begin(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	defer tx.Rollback(c)
	q, msg, err := a.computeQuote(c, tx, req.PackageCode, req.PromoCode)
	if err != nil {
		a.internal(c, err)
		return
	}
	if msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	c.JSON(http.StatusOK, q)
}

func orderNumber() string {
	b := make([]byte, 3)
	_, _ = rand.Read(b)
	return "DTG-" + time.Now().Format("060102") + "-" + strings.ToUpper(hex.EncodeToString(b))
}

// createOrder records a pending order with the package snapshot. Payment is confirmed
// manually by admin (ADM-06) until a payment gateway is configured.
func (a *App) createOrder(c *gin.Context) {
	var req orderReq
	if !bind(c, &req) {
		return
	}
	tx, err := a.db.Begin(c)
	if err != nil {
		a.internal(c, err)
		return
	}
	defer tx.Rollback(c)
	q, msg, err := a.computeQuote(c, tx, req.PackageCode, req.PromoCode)
	if err != nil {
		a.internal(c, err)
		return
	}
	if msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	if _, err := tx.Exec(c, `UPDATE orders SET status='cancelled' WHERE space_id=$1 AND status='pending'`, sp(c).ID); err != nil {
		a.internal(c, err)
		return
	}
	var id, number string
	err = tx.QueryRow(c, `INSERT INTO orders (number, user_id, space_id, kind, package, promo_code, subtotal, discount, total)
		VALUES ($1,$2,$3,$4,$5,NULLIF($6,''),$7,$8,$9) RETURNING id, number`,
		orderNumber(), c.GetString("user_id"), sp(c).ID, q.Kind, q.Package, q.PromoCode, q.Subtotal, q.Discount, q.Total).Scan(&id, &number)
	if err != nil {
		a.dbErr(c, err)
		return
	}
	if err := tx.Commit(c); err != nil {
		a.internal(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id, "number": number, "total": q.Total})
}

// confirmOrder marks an order paid and activates the package on its space in one transaction.
// Idempotent: a second confirmation of the same order is a no-op conflict.
func (a *App) confirmOrder(c *gin.Context, tx pgx.Tx, orderID, method, ref string) (bool, error) {
	var spaceID, promo string
	var pkg []byte
	err := tx.QueryRow(c, `UPDATE orders SET status='paid', paid_at=now(), payment_method=$2, payment_ref=$3
		WHERE id=$1 AND status='pending' RETURNING space_id, package, coalesce(promo_code,'')`, orderID, method, ref).
		Scan(&spaceID, &pkg, &promo)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	_, err = tx.Exec(c, `UPDATE spaces SET package=$2::jsonb, package_code=$2::jsonb->>'code', paid=true,
		active_until=greatest(active_until, now() + make_interval(days => ($2::jsonb->>'active_days')::int)),
		status=CASE WHEN status='archived' THEN 'draft' ELSE status END, updated_at=now() WHERE id=$1`, spaceID, string(pkg))
	if err != nil {
		return false, err
	}
	if promo != "" {
		if _, err := tx.Exec(c, `UPDATE promos SET used=used+1 WHERE code=$1`, promo); err != nil {
			return false, err
		}
	}
	return true, nil
}
