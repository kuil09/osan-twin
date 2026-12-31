-- One counter per Korean calendar day and broad feature. No raw event rows.
create table if not exists usage_daily (
  day date not null,
  feature text not null check (feature in (
    'pageview', 'map', 'bus', 'traffic', 'news', 'today', 'apply', 'changes', 'cameras', 'station'
  )),
  total bigint not null check (total > 0),
  primary key (day, feature)
);
