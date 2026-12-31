"use client";

import { useEffect, useMemo, useState } from "react";
import { DONGS, EVENT_CATEGORIES, labelOf, weatherLabel } from "@/lib/labels";
import { formatDate, formatDateTime, formatNumber, haversineM, safeHttpUrl } from "@/lib/format";
import { readDongPref, writeDongPref } from "@/lib/dong-pref";
import { ClayWeather } from "@/components/ClayBits";
import { Sparkline } from "@/components/Charts";
import type { EventsPayload } from "@/lib/live/events";
import type { LivePayload } from "@/lib/live/openmeteo";
import type { FeedState } from "@/lib/live/keyed";

type DongFeature = {
  properties: { name: string; center: [number, number] };
};

export function HomeView({
  initialLive,
  initialEvents,
  initialFeeds,
  dongCenters,
}: {
  initialLive: LivePayload;
  initialEvents: EventsPayload;
  initialFeeds: FeedState[];
  dongCenters: Record<string, [number, number]>;
}) {
  const [dong, setDong] = useState("");
  const [category, setCategory] = useState("");
  const [live, setLive] = useState(initialLive);
  const [events, setEvents] = useState(initialEvents);
  const [feeds, setFeeds] = useState(initialFeeds);

  useEffect(() => {
    setDong(readDongPref());
    const sync = () => setDong(readDongPref());
    window.addEventListener("osan-dong-pref", sync);
    return () => window.removeEventListener("osan-dong-pref", sync);
  }, []);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const [liveResponse, eventsResponse, feedsResponse] = await Promise.all([
          fetch("/api/live"),
          fetch("/api/events"),
          fetch("/api/feeds"),
        ]);
        if (stop) return;
        if (liveResponse.ok) setLive(await liveResponse.json() as LivePayload);
        if (eventsResponse.ok) setEvents(await eventsResponse.json() as EventsPayload);
        if (feedsResponse.ok) {
          const payload = await feedsResponse.json() as { feeds: FeedState[] };
          setFeeds(payload.feeds);
        }
      } catch {
        // Keep the snapshot already rendered if a refresh request fails.
      }
    };
    void load();
    return () => {
      stop = true;
    };
  }, []);

  const weather = live.weather;
  const air = live.openmeteo.air_current;
  const stationAir = feeds.find((feed) => feed.id === "airkorea" && feed.status === "active")?.data as
    | { station?: string; data_time?: string | null; latest?: Record<string, unknown> }
    | undefined;
  const stationLatest = stationAir?.latest;
  const water = feeds.find((feed) => feed.id === "hrfco_water" && feed.status === "active")?.data as
    | {
        currentLevel?: number;
        status?: string;
        observedAt?: string;
        gauge?: { name?: string };
        series?: Array<{ observedAt?: string; level?: number | null }>;
        thresholds?: {
          attention?: number | null;
          advisory?: number | null;
          warning?: number | null;
          serious?: number | null;
          plannedFlood?: number | null;
          unit?: string;
          labels?: Record<string, string>;
        };
        gauges?: Array<{ name?: string; wl_m?: string; obs_time?: string }>;
      }
    | undefined;
  const waterSeries = (water?.series ?? [])
    .filter((point) => point.level != null && Number.isFinite(point.level))
    .map((point) => ({ x: String(point.observedAt ?? ""), y: Number(point.level) }));
  const waterThresholds = water?.thresholds
    ? ([
        ["attention", water.thresholds.attention],
        ["plannedFlood", water.thresholds.plannedFlood],
        ["advisory", water.thresholds.advisory],
        ["warning", water.thresholds.warning],
        ["serious", water.thresholds.serious],
      ] as const)
        .filter(([, value]) => value != null)
        .map(([key, value]) => `${water.thresholds?.labels?.[key] ?? key} ${formatNumber(value, 1)} ${water.thresholds?.unit ?? "m"}`)
    : [];
  const center = dong ? dongCenters[dong] : null;

  const filtered = useMemo(() => {
    return events.events.filter((event) => {
      if (category && event.category !== category) return false;
      if (!dong) return true;
      return event.dongs.includes(dong) || event.dongs.includes("오산시 전체");
    });
  }, [events.events, category, dong]);

  const offices = events.verified_services.public_offices.filter((office) => !dong || !office.dong || office.dong === dong);
  const libraries = [...events.verified_services.libraries].sort((a, b) => {
    if (!center || a.lat == null || a.lon == null || b.lat == null || b.lon == null) return 0;
    return haversineM(center[0], center[1], a.lat, a.lon) - haversineM(center[0], center[1], b.lat, b.lon);
  });

  return (
    <main className="page">
      <h1>오늘의 오산</h1>

      <div className="row" style={{ marginBottom: 14 }}>
        <label className="small">
          내 동네{" "}
          <select
            value={dong}
            onChange={(event) => {
              setDong(event.target.value);
              writeDongPref(event.target.value);
            }}
          >
            <option value="">오산시 전체</option>
            {DONGS.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </label>
        <span className="muted small">{formatDateTime(events.generated_at_kst)}</span>
      </div>

      <section className="grid two">
        <article className="card">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2>소식과 공지</h2>
            <select value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">모든 분류</option>
              {Object.entries(EVENT_CATEGORIES).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </div>
          <div className="list">
            {filtered.slice(0, 18).map((event) => {
              const href = safeHttpUrl(event.sources[0]?.url);
              return (
                <div className="item" key={`${event.title}-${event.published_at_kst}`}>
                  {href ? <a href={href} target="_blank" rel="noreferrer"><strong>{event.title}</strong></a> : <strong>{event.title}</strong>}
                  <span className="small muted">
                    {labelOf(EVENT_CATEGORIES, event.category)} · {formatDate(event.published_at_kst)} · {event.sources.map((source) => source.publisher).join(", ")}
                  </span>
                </div>
              );
            })}
          </div>
        </article>

        <div className="grid">
          <article className="card">
            <h2>응급 진료</h2>
            {events.verified_services.emergency_medical.map((item) => (
              <ServiceItem key={item.name} item={item} center={center} />
            ))}
          </article>
          <article className="card">
            <h2>공공심야약국</h2>
            {events.verified_services.public_night_pharmacy.map((item) => (
              <ServiceItem key={item.name} item={item} center={center} />
            ))}
          </article>
          <article className="card">
            <h2>공공기관</h2>
            <div className="list">
              {offices.map((item) => (
                <ServiceItem key={item.name} item={item} center={center} />
              ))}
            </div>
          </article>
          <article className="card">
            <h2>도서관</h2>
            <div className="list">
              {libraries.map((item) => (
                <div className="item" key={item.name}>
                  <strong>{item.name}</strong>
                  <span className="small muted">{item.address}</span>
                  {item.hours ? <span className="small">평일 {item.hours.weekday} · 토 {item.hours.saturday}</span> : <span className="small muted">운영시간 자료 없음</span>}
                  {center && item.lat != null && item.lon != null ? (
                    <span className="small muted">선택한 동네 중심에서 직선 {Math.round(haversineM(center[0], center[1], item.lat, item.lon)).toLocaleString("ko-KR")} m</span>
                  ) : null}
                </div>
              ))}
            </div>
          </article>
        </div>
      </section>

      <section className="grid three" style={{ marginTop: 14 }}>
        <article className="card">
          <div className="weather-head">
            {weather.sky_code != null && <ClayWeather code={weather.sky_code} />}
            <div>
              <h2>현재 날씨{weather.estimated ? <> <span className="tag">추정</span></> : null}</h2>
              <div className="stat"><b>{formatNumber(weather.temp_c, 1)}°</b><span>{weather.label || weatherLabel(weather.sky_code)}</span></div>
            </div>
          </div>
          <p className="small">
            {weather.apparent_c != null ? `체감 ${formatNumber(weather.apparent_c, 1)}° · ` : ""}
            습도 {formatNumber(weather.humidity)}%
          </p>
          <p className="small">
            바람 {weather.wind_ms != null ? `${formatNumber(weather.wind_ms, 1)} m/s` : `${formatNumber(weather.wind_kmh, 1)} km/h`} · 강수 {weather.rain_text}
          </p>
          {weather.days.length ? (
            <div className="list" style={{ marginTop: 10 }}>
              {weather.days.map((day) => (
                <div className="item" key={day.name}>
                  <strong>{day.name}</strong>
                  <span className="small muted">최저 {formatNumber(day.tmn, 1)}° · 최고 {formatNumber(day.tmx, 1)}° · 강수확률 {formatNumber(day.pop)}%</span>
                </div>
              ))}
            </div>
          ) : null}
        </article>
        <article className="card">
          {stationLatest ? (
            <>
              <h2>대기질</h2>
              <div className="stat"><b>PM2.5 {String(stationLatest.pm25Value ?? "—")}</b><span>PM10 {String(stationLatest.pm10Value ?? "—")}</span></div>
              <p className="small">{stationAir?.station ?? "오산동"} · {String(stationAir?.data_time ?? stationLatest.dataTime ?? "")}</p>
            </>
          ) : (
            <>
              <h2>대기질 <span className="tag">추정</span></h2>
              <div className="stat"><b>PM2.5 {formatNumber(Number(air.pm2_5), 1)}</b><span>PM10 {formatNumber(Number(air.pm10), 1)}</span></div>
              <p className="small">미국 AQI {formatNumber(Number(air.us_aqi))} · 오존 {formatNumber(Number(air.ozone), 1)}</p>
            </>
          )}
        </article>
        <article className="card">
          <h2>시간별 예보{weather.estimated ? <> <span className="tag">추정</span></> : null}</h2>
          <div className="list">
            {weather.hourly.map((hour) => (
              <div className="item" key={hour.time}>
                <strong>{hour.time} · {formatNumber(hour.temp_c, 1)}°</strong>
                <span className="small muted">{hour.label || "날씨"} · 강수확률 {formatNumber(hour.pop)}%</span>
              </div>
            ))}
          </div>
        </article>
      </section>

      {water && (water.currentLevel != null || water.gauges?.[0]) ? (
        <article className="card" style={{ marginTop: 14 }}>
          <h2>오산천 수위</h2>
          {water.currentLevel != null ? (
            <>
              <div className="stat"><b>{formatNumber(water.currentLevel, 2)} m</b><span>{water.status ?? "—"}</span></div>
              <p className="small">{water.gauge?.name ?? "오산시(탑동대교)"} · {formatDateTime(water.observedAt)}</p>
              {waterSeries.length >= 2 ? <Sparkline compact points={waterSeries} label="오산천 24시간 수위" /> : null}
              {waterThresholds.length ? <p className="small muted">{waterThresholds.join(" · ")}</p> : null}
            </>
          ) : (
            <>
              <div className="stat"><b>{water.gauges?.[0]?.wl_m ?? "—"} m</b><span>{water.gauges?.[0]?.name ?? "오산시(탑동대교)"}</span></div>
              <p className="small">{water.gauges?.[0]?.obs_time ?? ""}</p>
            </>
          )}
        </article>
      ) : null}

      <FeedNote feeds={feeds} />
    </main>
  );
}

function FeedNote({ feeds }: { feeds: FeedState[] }) {
  const live = feeds.filter((feed) => feed.status === "active");
  if (!live.length) return null;
  return (
    <aside className="feed-note">
      <div className="list">
        {live.map((feed) => (
          <div className="item" key={feed.id}>
            <strong>{feed.label}</strong>
            <FeedBody id={feed.id} data={feed.data} />
          </div>
        ))}
      </div>
    </aside>
  );
}

function ServiceItem({
  item,
  center,
}: {
  item: { name: string; address?: string; lat?: number | null; lon?: number | null; hours?: string; hours_source?: string; note?: string; coord_note?: string; phone?: string; dong?: string | null };
  center: [number, number] | null;
}) {
  return (
    <div className="item">
      <strong>{item.name}</strong>
      <span className="small muted">{item.address}{item.dong ? ` · ${item.dong}` : ""}</span>
      {item.hours ? <span className="small">{item.hours}</span> : null}
      {item.phone ? <span className="small">{item.phone}</span> : null}
      {item.coord_note ? <span className="tag">대략 위치</span> : null}
      {center && item.lat != null && item.lon != null ? (
        <span className="small muted">선택한 동네 중심에서 직선 {Math.round(haversineM(center[0], center[1], item.lat, item.lon)).toLocaleString("ko-KR")} m</span>
      ) : null}
    </div>
  );
}

function FeedBody({ id, data }: { id: string; data: unknown }) {
  if (!data || typeof data !== "object") return <span className="small muted">표시할 값이 없습니다.</span>;
  const record = data as Record<string, unknown>;
  if (id === "safekorea_sms" && Array.isArray(record.messages)) {
    return (
      <div className="list">
        {(record.messages as Array<{ message?: string; region?: string }>).slice(0, 3).map((message, index) => (
          <span className="small" key={index}>{message.region} · {message.message}</span>
        ))}
      </div>
    );
  }
  if (id === "airkorea" && record.latest && typeof record.latest === "object") {
    const latest = record.latest as Record<string, unknown>;
    return <span className="small">PM10 {String(latest.pm10Value ?? "—")} · PM2.5 {String(latest.pm25Value ?? "—")} · {String(record.data_time ?? latest.dataTime ?? "")}</span>;
  }
  if (id === "hrfco_water") {
    if (typeof record.currentLevel === "number") {
      return <span className="small">{formatNumber(record.currentLevel, 2)} m · {String(record.status ?? "")} · {String(record.observedAt ?? "")}</span>;
    }
    if (Array.isArray(record.gauges) && record.gauges[0] && typeof record.gauges[0] === "object") {
      const gauge = record.gauges[0] as { name?: string; wl_m?: string; obs_time?: string };
      return <span className="small">{gauge.name ?? "관측소"} · {gauge.wl_m ?? "—"} m · {gauge.obs_time ?? ""}</span>;
    }
  }
  if (id === "kma_weather") {
    if (typeof record.temp_c === "number") {
      return <span className="small">{formatNumber(record.temp_c, 1)}° · {String(record.label ?? "")} · {String(record.observed_at ?? "")}</span>;
    }
    if (record.observations && typeof record.observations === "object") {
      const observations = record.observations as Record<string, string>;
      return <span className="small">기온 {observations.T1H ?? "—"}° · 습도 {observations.REH ?? "—"}%</span>;
    }
  }
  if (id === "gbis_bus" && Array.isArray(record.arrivals)) {
    return (
      <div className="list">
        {(record.arrivals as Array<{ route_name?: string | null; predict_min_1?: string | null; station_id?: string }>).slice(0, 4).map((arrival, index) => (
          <span className="small" key={index}>{arrival.route_name ?? "노선"} · {arrival.predict_min_1 ?? "—"}분 · 정류장 {arrival.station_id}</span>
        ))}
      </div>
    );
  }
  return null;
}

export type { DongFeature };
