create table if not exists reports (
  id text primary key,
  kind text not null,
  target_type text not null,
  target_id text,
  lat double precision,
  lon double precision,
  note text,
  reporter text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  yes_count integer not null default 0,
  no_count integer not null default 0,
  hidden boolean not null default false
);

create table if not exists report_votes (
  report_id text not null,
  voter text not null,
  vote text not null,
  created_at timestamptz not null default now(),
  primary key (report_id, voter)
);

create table if not exists report_flags (
  report_id text not null,
  reporter text not null,
  created_at timestamptz not null default now(),
  primary key (report_id, reporter)
);

create table if not exists owner_posts (
  id text primary key,
  place_id text not null,
  place_name text,
  body text not null,
  author text not null,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

create index if not exists reports_expires_idx on reports (expires_at);
create index if not exists owner_posts_place_idx on owner_posts (place_id);
