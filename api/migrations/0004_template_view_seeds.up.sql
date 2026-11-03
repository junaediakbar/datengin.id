-- One-time marker for seeded built-in template views. Seeding runs on boot and must not
-- resurrect a template whose assets an admin deliberately cleared.
CREATE TABLE template_view_seeds (
  template_name text PRIMARY KEY,
  seeded_at timestamptz NOT NULL DEFAULT now()
);
