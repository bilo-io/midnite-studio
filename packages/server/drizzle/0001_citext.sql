-- Custom migration (Phase 156 Theme B): `invites.email` is `citext`, so the
-- extension must exist before 0002 creates the table. Neon ships it.
CREATE EXTENSION IF NOT EXISTS citext;
