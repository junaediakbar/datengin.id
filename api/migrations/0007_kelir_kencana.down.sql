DELETE FROM template_view_seeds WHERE template_name = 'Kelir Kencana';
DELETE FROM templates WHERE name = 'Kelir Kencana'
  AND NOT EXISTS (SELECT 1 FROM spaces s WHERE s.template_id = templates.id);
