DELETE FROM template_view_seeds WHERE template_name = 'Songket Gadang';
DELETE FROM templates WHERE name = 'Songket Gadang'
  AND NOT EXISTS (SELECT 1 FROM spaces s WHERE s.template_id = templates.id);
