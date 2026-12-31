"use client";

import { useEffect, useState } from "react";
import { mapWeatherExpiresAt, mapWeatherProps, type Dust } from "@/lib/weather-status";
import { pollJson } from "./client-cache";
import type { WeatherView } from "./openmeteo";

type WeatherResponse = { weather: WeatherView; openmeteo?: { air_current?: Dust } };

// All views share the same public request, including while registration is open.
export function useMapWeather() {
  const [payload, setPayload] = useState<WeatherResponse>();
  const weather = payload?.weather;
  const [, refresh] = useState(0);

  useEffect(() => pollJson<WeatherResponse>("/api/live", 15 * 60_000, value => {
    if (value?.weather) setPayload(value);
  }, 5 * 60_000, undefined, value => mapWeatherExpiresAt(value.weather)), []);

  useEffect(() => {
    const deadline = mapWeatherExpiresAt(weather);
    if (!deadline) return;
    let timer: number;
    function check() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const remaining = deadline - Date.now();
      if (remaining > 0) timer = window.setTimeout(check, remaining);
      else refresh(n => n + 1);
    }
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [weather]);

  return {weather, air:payload?.openmeteo?.air_current, mapWeather:mapWeatherProps(weather)};
}
