DELETE FROM template_view_seeds WHERE template_name = 'Taman Merak';
DELETE FROM templates WHERE name = 'Taman Merak'
  AND NOT EXISTS (SELECT 1 FROM spaces s WHERE s.template_id = templates.id);
