-- Populate distinct-concept preview thumbnails for the six classic templates.
UPDATE templates SET theme = jsonb_set(theme, '{preview}', '"/templates/senja-malam.webp"') WHERE name = 'Senja Malam' AND NOT (theme ? 'preview');
UPDATE templates SET theme = jsonb_set(theme, '{preview}', '"/templates/ceria.webp"') WHERE name = 'Ceria' AND NOT (theme ? 'preview');
UPDATE templates SET theme = jsonb_set(theme, '{preview}', '"/templates/hening-putih.webp"') WHERE name = 'Hening Putih' AND NOT (theme ? 'preview');
UPDATE templates SET theme = jsonb_set(theme, '{preview}', '"/templates/sekar-jingga.webp"') WHERE name = 'Sekar Jingga' AND NOT (theme ? 'preview');
UPDATE templates SET theme = jsonb_set(theme, '{preview}', '"/templates/toga.webp"') WHERE name = 'Toga' AND NOT (theme ? 'preview');
UPDATE templates SET theme = jsonb_set(theme, '{preview}', '"/templates/zamrud.webp"') WHERE name = 'Zamrud' AND NOT (theme ? 'preview');
