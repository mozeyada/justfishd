-- Application role: non-superuser, owns the justfishd database.
-- Local development only; production/staging roles are managed by Railway.
CREATE ROLE justfishd_app LOGIN PASSWORD 'justfishd_app' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE DATABASE justfishd OWNER justfishd_app;
