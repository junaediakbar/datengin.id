DROP TABLE IF EXISTS audit_logs, abuse_reports, pages, faqs, checkins, gifts, wishes, guests, event_sessions, orders, space_invites, space_members, spaces, templates, promos, packages, sessions, admins, users CASCADE;
DROP FUNCTION IF EXISTS audit_logs_append_only();
