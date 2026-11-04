-- Songket Gadang: premium Minangkabau template with its own animated view
-- (views/templates/songket-gadang). style "batik" is the fallback ornament set if an admin
-- clears the view and the invitation drops back to the classic layout.
INSERT INTO templates (name, event_types, tier, theme, status) VALUES
 ('Songket Gadang', '{pernikahan}', 'premium',
  '{"style":"batik","primary":"#8E1F23","accent":"#C9A24A","on_primary":"#FFFFFF","bg":"#F4ECDF","text":"#2B1A17","font":"Cormorant Garamond","preview":"/templates/songket-gadang.webp"}', 'published');
