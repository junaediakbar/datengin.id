DELETE FROM template_view_seeds WHERE template_name = 'Gapura Kamboja';
DELETE FROM templates WHERE name = 'Gapura Kamboja'
  AND NOT EXISTS (SELECT 1 FROM spaces s WHERE s.template_id = templates.id);
