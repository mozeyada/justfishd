-- audit_log is append-only (ROADMAP §2.5): UPDATE, DELETE and TRUNCATE are
-- denied at the database level for every role — including the table owner,
-- whose ownership would bypass a plain REVOKE — via triggers that raise
-- before any row change (audit A-12). Maintenance that must retire old rows
-- first drops the triggers as a deliberate, auditable step.
CREATE FUNCTION "public"."audit_log_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only (UPDATE, DELETE and TRUNCATE are forbidden)';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "audit_log_row_immutable"
  BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW
  EXECUTE FUNCTION "public"."audit_log_immutable"();--> statement-breakpoint
CREATE TRIGGER "audit_log_truncate_immutable"
  BEFORE TRUNCATE ON "audit_log"
  FOR EACH STATEMENT
  EXECUTE FUNCTION "public"."audit_log_immutable"();--> statement-breakpoint
REVOKE UPDATE, DELETE ON "audit_log" FROM PUBLIC;
