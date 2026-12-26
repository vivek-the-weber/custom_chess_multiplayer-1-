-- Run this once in Supabase SQL Editor (after schema.sql and schema_accounts.sql).
-- Stores each player's remaining time, in milliseconds.
alter table games add column if not exists white_ms integer not null default 600000;
alter table games add column if not exists black_ms integer not null default 600000;
