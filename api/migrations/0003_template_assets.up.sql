-- Per-template custom view assets. html is the body fragment rendered against the
-- invitation view model; css and js are injected into the page shell as-is (admin-authored).
-- Empty html keeps the template on the built-in invite.html layout.
CREATE TABLE template_assets (
  template_id uuid PRIMARY KEY REFERENCES templates(id) ON DELETE CASCADE,
  html text NOT NULL DEFAULT '',
  css  text NOT NULL DEFAULT '',
  js   text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
