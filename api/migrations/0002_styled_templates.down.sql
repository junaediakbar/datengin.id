DELETE FROM templates WHERE name IN ('Parang Emas', 'Sage Botani', 'Mihrab Zamrud', 'Groovy 70', 'Sampul Editorial')
  AND NOT EXISTS (SELECT 1 FROM spaces s WHERE s.template_id = templates.id);
