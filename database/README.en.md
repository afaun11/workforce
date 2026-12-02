# database/

> Indonesian version: README.md

`postgres/NNN_*.sql` = the PostgreSQL 16 schema of WFM Medika, run in order by the postgres image while the
database volume is still empty (`/docker-entrypoint-initdb.d`), or manually with `psql` for an existing database.

Rules: every file is idempotent (`CREATE TABLE IF NOT EXISTS`, etc.); a schema change = a new file with the next
number. The Node server never runs CREATE/ALTER.

Stage 0: still empty. The first file (`001_schema.sql`) is created in stage 1.
