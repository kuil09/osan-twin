-- Isolate new consent from the original usage_daily constraint and old clients.
-- No identifier, exact timestamp, location, source URL or per-visit records.
create table if not exists usage_metrics_daily (
  day date not null,
  feature text not null check (feature in (
    'pageview', 'map', 'bus', 'traffic', 'news', 'today', 'apply', 'changes', 'cameras', 'station',
    'officials', 'pay', 'jobs', 'services', 'benefits', 'schools', 'rentals', 'videos', 'pins',
    'view2', 'day_first', 'day_back', 'sec10', 'sec60',
    'from_direct', 'from_search', 'from_social', 'from_share', 'from_other', 'from_self',
    'share_open', 'share_used', 'route_open', 'route_go'
  )),
  total bigint not null check (total > 0),
  primary key (day, feature)
);
