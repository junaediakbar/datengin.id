-- Kelir Kencana: premium Javanese valley template with its own animated view
-- (views/templates/kelir-kencana). style "batik" is the fallback ornament set if an admin
-- clears the view and the invitation drops back to the classic layout.
INSERT INTO templates (name, event_types, tier, theme, status) VALUES
 ('Kelir Kencana', '{pernikahan}', 'premium',
  '{"style":"batik","primary":"#22365A","accent":"#C9A257","on_primary":"#FFFFFF","bg":"#F3ECDD","text":"#1D2436","font":"Cormorant Garamond","preview":"/templates/kelir-kencana.webp"}', 'published');
