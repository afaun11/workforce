# database/

> English version: README.en.md

`postgres/NNN_*.sql` = skema PostgreSQL 16 WFM Medika, dijalankan berurutan oleh image postgres saat volume
database masih kosong (`/docker-entrypoint-initdb.d`), atau manual dengan `psql` untuk database yang sudah ada.

Aturan: setiap file idempoten (`CREATE TABLE IF NOT EXISTS`, dst.), perubahan skema = file baru dengan nomor
berikutnya. Server Node tidak pernah menjalankan CREATE/ALTER.

Tahap 0: masih kosong. File pertama (`001_schema.sql`) dibuat di tahap 1.
