-- Single shared reservation for all application instances. No credential data.
create table if not exists its_traffic_refresh (
  singleton boolean primary key default true check (singleton),
  month_kst text not null default '',
  calls integer not null default 0 check (calls between 0 and 900),
  attempted_at timestamptz,
  snapshot jsonb
);
insert into its_traffic_refresh (singleton) values (true) on conflict do nothing;
