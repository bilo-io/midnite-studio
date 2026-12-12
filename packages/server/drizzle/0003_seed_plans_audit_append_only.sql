-- Custom migration (Phase 156 Theme B).
--
-- 1. The plan catalogue: exactly free, pro, team (`src/db/plans.ts` holds the
--    same rows; `schema.test.ts` checks both). `stripe_price_id` stays null
--    here because a migration cannot read the environment: `seedPlanPrices`
--    (`src/db/plans.ts`) fills pro and team from STRIPE_PRICE_*_MONTHLY.
INSERT INTO "plans" ("id", "name", "stripe_price_id", "seat_based", "sort") VALUES
	('free', 'Free', NULL, false, 0),
	('pro', 'Pro', NULL, false, 1),
	('team', 'Team', NULL, true, 2)
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
-- 2. audit_log is append-only: refuse UPDATE, DELETE and TRUNCATE in Postgres
--    too, not just by convention in `src/`.
CREATE OR REPLACE FUNCTION "audit_log_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'audit_log is append-only (% refused)', TG_OP;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "audit_log_append_only"
	BEFORE UPDATE OR DELETE ON "audit_log"
	FOR EACH ROW EXECUTE FUNCTION "audit_log_append_only"();
--> statement-breakpoint
CREATE TRIGGER "audit_log_no_truncate"
	BEFORE TRUNCATE ON "audit_log"
	FOR EACH STATEMENT EXECUTE FUNCTION "audit_log_append_only"();
