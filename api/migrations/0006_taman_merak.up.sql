-- Taman Merak: premium chinoiserie garden template with its own animated view
-- (views/templates/taman-merak). style "botanical" is the fallback ornament set if an admin
-- clears the view and the invitation drops back to the classic layout.
INSERT INTO templates (name, event_types, tier, theme, status) VALUES
 ('Taman Merak', '{pernikahan}', 'premium',
  '{"style":"botanical","primary":"#5E6E52","accent":"#A9B79A","on_primary":"#FFFFFF","bg":"#EEF0E6","text":"#2F3A2C","font":"Cormorant Garamond","preview":"/templates/taman-merak.webp"}', 'published');
