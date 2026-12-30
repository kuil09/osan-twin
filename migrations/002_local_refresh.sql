create table if not exists local_refresh (
  id text primary key,
  payload text not null,
  updated_at timestamptz not null default now()
);
