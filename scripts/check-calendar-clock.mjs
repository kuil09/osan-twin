// For the historical year-end calendar browser tests in an isolated local build.
// Start with node --import ./scripts/check-calendar-clock.mjs node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3502
import { readdirSync } from "node:fs";

if (!/[/\\]next[/\\]dist[/\\]bin[/\\]next$/.test(process.argv[1]) ||
    !/^start -H 127\.0\.0\.1 -p \d{4,5}$/.test(process.argv.slice(2).join(" ")) ||
    readdirSync(".").some(n=>/^\.env($|\.)/.test(n) && n!==".env.example") ||
    Object.keys(process.env).some(n=>/DATABASE_URL|API_KEY|SERVICE_KEY|TOKEN|SECRET|^VERCEL/.test(n))) {
  throw Error("Use a private, credential-free localhost build for the calendar replay");
}

// Next copies Date's own properties at startup. Expose parse and UTC as well.
// Let time advance normally so request timeouts and response caches still work.
const Original = Date;
const shift = Original.parse("2026-12-31T12:10:00+09:00") - Original.now();
class CalendarDate extends Original {
  constructor(...args) {
    if (args.length) super(...args);
    else super(CalendarDate.now());
  }
  static parse = Original.parse;
  static UTC = Original.UTC;
  static now() {return Original.now()+shift;}
}
globalThis.Date = CalendarDate;
