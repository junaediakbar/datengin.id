-- Five styled templates from the design concepts in generated-images/.
-- theme.style picks the ornament set in views/invite.html; accent tints ornaments,
-- on_primary is the text color on primary buttons; preview is the gallery thumbnail.
INSERT INTO templates (name, event_types, tier, theme, status) VALUES
 ('Parang Emas', '{pernikahan,khitanan}', 'standard',
  '{"style":"batik","primary":"#5B3A1E","accent":"#B8893B","on_primary":"#FFFFFF","bg":"#FBF5EA","text":"#3D2B1F","font":"Cormorant Garamond","preview":"/templates/batik.jpg"}', 'published'),
 ('Sage Botani', '{pernikahan,ulang_tahun,gathering}', 'standard',
  '{"style":"botanical","primary":"#50705A","accent":"#7FA087","on_primary":"#FFFFFF","bg":"#FBFAF5","text":"#33413A","font":"Great Vibes","preview":"/templates/botanical.jpg"}', 'published'),
 ('Mihrab Zamrud', '{aqiqah,khitanan,pernikahan}', 'standard',
  '{"style":"islami","primary":"#D4AF37","accent":"#D4AF37","on_primary":"#1B2A22","bg":"#0B4D3B","text":"#F7F1E1","font":"Amiri","preview":"/templates/islami.jpg"}', 'published'),
 ('Groovy 70', '{ulang_tahun,gathering}', 'standard',
  '{"style":"retro","primary":"#B9351C","accent":"#B9351C","on_primary":"#FFFFFF","bg":"#F3B53F","text":"#3A1C0B","font":"Shrikhand","preview":"/templates/retro.jpg"}', 'published'),
 ('Sampul Editorial', '{wisuda,pernikahan,ulang_tahun}', 'standard',
  '{"style":"editorial","primary":"#D7261E","accent":"#111111","on_primary":"#FFFFFF","bg":"#F4F4F2","text":"#111111","font":"Bodoni Moda","preview":"/templates/editorial.jpg"}', 'published');
