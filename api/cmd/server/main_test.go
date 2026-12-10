package main

import "testing"

func TestMigrateURL(t *testing.T) {
	cases := map[string]string{
		"postgres://u:p@h:5432/db?sslmode=disable":                                   "pgx5://u:p@h:5432/db?sslmode=disable",
		"postgresql://u:p@ep-x.neon.tech/db?sslmode=require&channel_binding=require": "pgx5://u:p@ep-x.neon.tech/db?sslmode=require&channel_binding=require",
	}
	for in, want := range cases {
		if got, err := migrateURL(in); err != nil || got != want {
			t.Errorf("migrateURL(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, bad := range []string{"", "mysql://u@h/db", "postgres:/h/db"} {
		if _, err := migrateURL(bad); err == nil {
			t.Errorf("migrateURL(%q): want error", bad)
		}
	}
}
