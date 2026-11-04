-- Gapura Kamboja: premium Balinese template with its own animated view
-- (views/templates/gapura-kamboja). style "botanical" is the fallback ornament set if an admin
-- clears the view and the invitation drops back to the classic layout.
INSERT INTO templates (name, event_types, tier, theme, status) VALUES
 ('Gapura Kamboja', '{pernikahan}', 'premium',
  '{"style":"botanical","primary":"#9C4A34","accent":"#B8925A","on_primary":"#FFFFFF","bg":"#F6EFE4","text":"#3A2A22","font":"Cormorant Garamond","preview":"/templates/gapura-kamboja.webp"}', 'published');
