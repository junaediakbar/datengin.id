package app

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

const testBlobToken = "vercel_blob_rw_StoreAbc_secret"

// withConfig swaps the env's server for one built from cfg (Secret and BaseURL filled in).
func (e *env) withConfig(cfg Config) {
	e.t.Helper()
	cfg.Secret, cfg.BaseURL = strings.Repeat("s", 40), "http://x"
	a, err := New(e.db, cfg)
	if err != nil {
		e.t.Fatal(err)
	}
	e.app, e.srv = a, httptest.NewServer(a.Router())
	e.t.Cleanup(e.srv.Close)
}

func (c *client) upload(spaceID, kind string, data []byte) (int, map[string]any) {
	c.e.t.Helper()
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	_ = w.WriteField("kind", kind)
	f, _ := w.CreateFormFile("file", "f")
	_, _ = f.Write(data)
	_ = w.Close()
	req, _ := http.NewRequest("POST", c.e.srv.URL+"/v1/spaces/"+spaceID+"/uploads", &body)
	req.Header.Set("Content-Type", w.FormDataContentType())
	res, err := c.h.Do(req)
	if err != nil {
		c.e.t.Fatal(err)
	}
	defer res.Body.Close()
	var m map[string]any
	_ = json.NewDecoder(res.Body).Decode(&m)
	return res.StatusCode, m
}

var pngBytes = []byte("\x89PNG\r\n\x1a\n0000000000000000")

func TestUploadToBlob(t *testing.T) {
	e := setup(t)
	var gotPath, gotAuth, gotAccess string
	fail := false
	blob := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if fail {
			http.Error(w, `{"error":{"code":"forbidden"}}`, http.StatusForbidden)
			return
		}
		gotPath, gotAuth, gotAccess = r.URL.Query().Get("pathname"), r.Header.Get("Authorization"), r.Header.Get("x-vercel-blob-access")
		_, _ = io.Copy(io.Discard, r.Body)
		_ = json.NewEncoder(w).Encode(map[string]string{"url": "https://storeabc.public.blob.vercel-storage.com/" + gotPath})
	}))
	t.Cleanup(blob.Close)
	e.withConfig(Config{BlobToken: testBlobToken, BlobAPI: blob.URL})

	u := e.user("blob@test.id")
	id := u.space("blob-upload")
	code, m := u.upload(id, "image", pngBytes)
	if code != http.StatusCreated {
		t.Fatalf("upload: %d %v", code, m)
	}
	url, _ := m["url"].(string)
	if want := "https://storeabc.public.blob.vercel-storage.com/uploads/" + id + "/"; !strings.HasPrefix(url, want) {
		t.Fatalf("url %q, want prefix %q", url, want)
	}
	if !strings.HasPrefix(gotPath, "uploads/"+id+"/") || !strings.HasSuffix(gotPath, ".png") {
		t.Fatalf("blob pathname %q", gotPath)
	}
	if gotAuth != "Bearer "+testBlobToken || gotAccess != "public" {
		t.Fatalf("blob headers: auth=%q access=%q", gotAuth, gotAccess)
	}

	// Music over 4 MB never reaches Blob: Vercel would reject the request body anyway.
	big := append([]byte("ID3"), make([]byte, 4<<20)...)
	if code, _ := u.upload(id, "music", big); code != http.StatusRequestEntityTooLarge {
		t.Fatalf("4 MB+ music: got %d want 413", code)
	}

	// A Blob failure surfaces as an error, never as a URL.
	fail = true
	if code, m := u.upload(id, "image", pngBytes); code != http.StatusInternalServerError || m["url"] != nil {
		t.Fatalf("blob failure: got %d %v", code, m)
	}

	// Another user's space stays closed to uploads.
	if code, _ := e.user("other@test.id").upload(id, "image", pngBytes); code != http.StatusForbidden && code != http.StatusNotFound {
		t.Fatalf("foreign upload: got %d", code)
	}
}

func TestOGImageForDiskAndBlobCovers(t *testing.T) {
	e := setup(t)
	owner := e.user("og@x.id")
	sid := owner.space("og-cover")
	e.buy(owner, sid, "akrab")
	owner.must(204, "POST", "/v1/spaces/"+sid+"/publish", nil)
	for cover, want := range map[string]string{
		"/uploads/" + sid + "/c.webp": "http://x/uploads/" + sid + "/c.webp",
		"https://storeabc.public.blob.vercel-storage.com/uploads/" + sid + "/c.webp": "https://storeabc.public.blob.vercel-storage.com/uploads/" + sid + "/c.webp",
	} {
		if _, err := e.db.Exec(context.Background(), `UPDATE spaces SET content = jsonb_set(content, '{cover}', to_jsonb($2::text)) WHERE id=$1`, sid, cover); err != nil {
			t.Fatal(err)
		}
		_, _, html := e.client().do("GET", "/u/og-cover", nil)
		if !strings.Contains(html, `property="og:image" content="`+want+`"`) {
			t.Errorf("cover %q: og:image missing %q", cover, want)
		}
	}
}

func TestCronMaintenance(t *testing.T) {
	e := setup(t)
	c := e.client()
	if code, _, _ := c.do("GET", "/v1/internal/maintenance", nil, "Authorization", "Bearer "); code != http.StatusUnauthorized {
		t.Fatalf("no secret configured: got %d want 401", code)
	}
	e.withConfig(Config{UploadDir: t.TempDir(), CronSecret: "cron-secret-0123456789"})
	if code, _, _ := c.do("GET", "/v1/internal/maintenance", nil); code != http.StatusUnauthorized {
		t.Fatalf("missing header: got %d want 401", code)
	}
	if code, _, _ := c.do("GET", "/v1/internal/maintenance", nil, "Authorization", "Bearer wrong"); code != http.StatusUnauthorized {
		t.Fatalf("wrong secret: got %d want 401", code)
	}
	if code, _, raw := c.do("GET", "/v1/internal/maintenance", nil, "Authorization", "Bearer cron-secret-0123456789"); code != http.StatusNoContent {
		t.Fatalf("right secret: got %d want 204: %s", code, raw)
	}
}

func TestNewRejectsMalformedBlobToken(t *testing.T) {
	for _, tok := range []string{"nope", "vercel_blob_rw__secret"} {
		if _, err := New(nil, Config{Secret: strings.Repeat("s", 40), BlobToken: tok}); err == nil {
			t.Errorf("token %q: want error", tok)
		}
	}
}

func TestSPAFromFS(t *testing.T) {
	a, err := New(nil, Config{Secret: strings.Repeat("s", 40), Web: fstest.MapFS{
		"index.html":           {Data: []byte("<!doctype html>index")},
		"assets/app-1.js":      {Data: []byte("js")},
		"manifest.webmanifest": {Data: []byte("{}")},
	}})
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(a.Router())
	t.Cleanup(srv.Close)
	get := func(path string) (int, string, http.Header) {
		res, err := http.Get(srv.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(b), res.Header
	}
	for _, p := range []string{"/", "/app/spaces/1", "/../../etc/passwd"} {
		if code, body, h := get(p); code != 200 || !strings.Contains(body, "index") || h.Get("Cache-Control") != "no-cache" {
			t.Errorf("%s: got %d %q cache=%q", p, code, body, h.Get("Cache-Control"))
		}
	}
	if code, body, h := get("/assets/app-1.js"); code != 200 || body != "js" || !strings.Contains(h.Get("Cache-Control"), "immutable") {
		t.Errorf("asset: got %d %q cache=%q", code, body, h.Get("Cache-Control"))
	}
	if code, _, _ := get("/v1/nope"); code != http.StatusNotFound {
		t.Errorf("/v1 miss: got %d want 404", code)
	}
}
