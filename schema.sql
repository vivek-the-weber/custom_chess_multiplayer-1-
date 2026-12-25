-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists games (
  code        text primary key,
  board       jsonb   not null,
  turn        text    not null,
  ep          jsonb,
  last        jsonb,
  over        boolean not null default false,
  result      text,
  white_token text,
  black_token text,
  move_count  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists game_moves (
  id          bigint generated always as identity primary key,
  game_code   text not null references games(code) on delete cascade,
  move_no     integer not null,
  color       text not null,
  fr integer not null, fc integer not null,
  tr integer not null, tc integer not null,
  promo       text,
  created_at  timestamptz not null default now()
);

create index if not exists game_moves_code_idx on game_moves (game_code, move_no);

-- Only the server (service role key) should read or write these tables.
alter table games enable row level security;
alter table game_moves enable row level security;
