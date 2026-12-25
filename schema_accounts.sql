-- Run this once in Supabase SQL Editor after schema.sql.
-- Links each game to the two player accounts.

alter table games add column if not exists white_user uuid references auth.users(id) on delete set null;
alter table games add column if not exists black_user uuid references auth.users(id) on delete set null;

create index if not exists games_white_user_idx on games (white_user);
create index if not exists games_black_user_idx on games (black_user);
