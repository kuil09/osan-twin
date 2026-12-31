import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const url = process.env.DATABASE_URL?.trim() ?? "";
const files = (await readdir("migrations").catch(() => []))
  .filter((file) => file.endsWith(".sql"))
  .sort();
if (url === "" || files.length === 0) {
  console.log("migrate: nothing to do");
  process.exit(0);
}
// Runtime-only installs are provisioned by the database owner separately.
// Check the migration ledger without granting schema ownership to the app.
const verify = process.env.OSAN_DB_VERIFY_ONLY === "1";
const client = new pg.Client({
  connectionString: verify ? url : process.env.DATABASE_URL_UNPOOLED?.trim() || url,
  connectionTimeoutMillis: 12_000,
  query_timeout: verify ? 12_000 : 90_000,
});
await client.connect();
try {
  if (verify) {
    const {rows} = await client.query("select name from schema_migrations");
    const seen = new Set(rows.map(row=>row.name));
    const missing = files.filter(name=>!seen.has(name));
    if (missing.length) throw Error("Missing database migrations: "+missing.join(", "));
    console.log("migrate: verified "+files.length+" migrations with runtime access");
  } else {
    await client.query("set lock_timeout = '60s'");
    await client.query("select pg_advisory_lock(7272741)");
    await client.query(
      "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    const done = new Set((await client.query("select name from schema_migrations")).rows.map((row) => row.name));
    for (const file of files.filter((item) => !done.has(item))) {
      await client.query("begin");
      try {
        await client.query(await readFile(`migrations/${file}`, "utf8"));
        await client.query("insert into schema_migrations (name) values ($1)", [file]);
        await client.query("commit");
        console.log(`migrate: applied ${file}`);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    }
  }
} finally {
  await client.end();
}
