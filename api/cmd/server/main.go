package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/golang-migrate/migrate/v4"
	_ "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	"github.com/golang-migrate/migrate/v4/source/iofs"
	"github.com/jackc/pgx/v5/pgxpool"

	"datengin.id/api/internal/app"
	"datengin.id/api/migrations"
)

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)).With("service", "datengin-api"))
	if err := run(); err != nil {
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

// migrateURL turns a postgres:// or postgresql:// URL (Neon uses the latter)
// into the pgx5:// form golang-migrate expects.
func migrateURL(dbURL string) (string, error) {
	for _, scheme := range []string{"postgres://", "postgresql://"} {
		if rest, ok := strings.CutPrefix(dbURL, scheme); ok {
			return "pgx5://" + rest, nil
		}
	}
	return "", errors.New("DATABASE_URL must start with postgres:// or postgresql://")
}

func migrateUp(migURL string) error {
	src, err := iofs.New(migrations.FS, ".")
	if err != nil {
		return err
	}
	m, err := migrate.NewWithSourceInstance("iofs", src, migURL)
	if err != nil {
		return err
	}
	defer m.Close()
	if err := m.Up(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
		return err
	}
	return nil
}

func run() error {
	// DATABASE_URL must be a direct connection: golang-migrate holds an advisory
	// lock, which a transaction-pooling proxy such as Neon's pooler drops.
	dbURL := os.Getenv("DATABASE_URL")
	migURL, err := migrateURL(dbURL)
	if err != nil {
		return err
	}
	if err := migrateUp(migURL); err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	db, err := pgxpool.New(ctx, env("DATABASE_URL_POOLED", dbURL))
	if err != nil {
		return err
	}
	defer db.Close()
	if err := app.EnsureAdmin(ctx, db, os.Getenv("ADMIN_EMAIL"), os.Getenv("ADMIN_PASSWORD")); err != nil {
		return err
	}
	if err := app.EnsureTemplateViews(ctx, db); err != nil {
		return err
	}
	web := embeddedWeb()
	if dir := os.Getenv("WEB_DIR"); dir != "" {
		web = os.DirFS(dir)
	}
	a, err := app.New(db, app.Config{
		Secret:       os.Getenv("APP_SECRET"),
		BaseURL:      env("BASE_URL", "http://localhost:8080"),
		UploadDir:    env("UPLOAD_DIR", "./data/uploads"),
		Web:          web,
		ContactWA:    os.Getenv("CONTACT_WA"),
		CookieSecure: os.Getenv("COOKIE_SECURE") == "true",
		BlobToken:    os.Getenv("BLOB_READ_WRITE_TOKEN"),
		BlobAPI:      env("VERCEL_BLOB_API_URL", "https://vercel.com/api/blob"),
		CronSecret:   os.Getenv("CRON_SECRET"),
		OnVercel:     os.Getenv("VERCEL") == "1",
	})
	if err != nil {
		return err
	}
	go a.RunMaintenance(ctx)

	srv := &http.Server{Addr: ":" + env("PORT", "8080"), Handler: a.Router(), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		<-ctx.Done()
		sctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = srv.Shutdown(sctx)
	}()
	slog.Info("listening", "addr", srv.Addr)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
