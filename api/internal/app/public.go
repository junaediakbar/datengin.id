package app

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func (a *App) publicRoutes(v1 *gin.RouterGroup) {
	p := v1.Group("/public")
	p.GET("/config", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"contact_wa": a.cfg.ContactWA, "base_url": a.cfg.BaseURL})
	})
	p.GET("/packages", func(c *gin.Context) {
		a.list(c, `SELECT code, name, price, active_days, guest_limit, wa_quota, gallery_limit, features
			FROM packages WHERE status='active' ORDER BY sort`)
	})
	p.GET("/templates", func(c *gin.Context) {
		a.list(c, `SELECT id, name, event_types, tier, theme FROM templates
			WHERE status='published' AND ($1='' OR $1=ANY(event_types)) ORDER BY tier, name`, c.Query("event_type"))
	})
	p.GET("/faqs", func(c *gin.Context) {
		a.list(c, `SELECT id, question, answer FROM faqs WHERE published ORDER BY sort`)
	})
	p.GET("/pages/:slug", func(c *gin.Context) {
		a.one(c, `SELECT slug, title, body, updated_at FROM pages WHERE slug=$1`, c.Param("slug"))
	})
	p.GET("/slug/:slug", func(c *gin.Context) {
		s := c.Param("slug")
		var taken bool
		if err := a.db.QueryRow(c, `SELECT EXISTS(SELECT 1 FROM spaces WHERE slug=$1)`, s).Scan(&taken); err != nil {
			a.internal(c, err)
			return
		}
		c.JSON(http.StatusOK, gin.H{"valid": slugRe.MatchString(s), "available": !taken})
	})
}
