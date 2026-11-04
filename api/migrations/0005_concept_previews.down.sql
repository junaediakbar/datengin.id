UPDATE templates SET theme = theme - 'preview'
WHERE name IN ('Senja Malam', 'Ceria', 'Hening Putih', 'Sekar Jingga', 'Toga', 'Zamrud')
  AND theme->>'preview' IN (
    '/templates/senja-malam.webp',
    '/templates/ceria.webp',
    '/templates/hening-putih.webp',
    '/templates/sekar-jingga.webp',
    '/templates/toga.webp',
    '/templates/zamrud.webp'
  );
