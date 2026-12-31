import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
const cache = globalThis as unknown as { dbPool?: pg.Pool; dbLocal?: Promise<PGlite> };

function pool() {
  if (!cache.dbPool) {
    cache.dbPool = new pg.Pool({
      connectionString: databaseUrl, max: 3, idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 5_000, query_timeout: 6_000, allowExitOnIdle: true,
    });
    // Neon may close idle sockets when the compute suspends. The pool
    // discards that client and opens a new one on the next query.
    cache.dbPool.on("error", () => console.warn("Idle database connection closed"));
  }
  return cache.dbPool;
}

function local() {
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return cache.dbLocal;
}

export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  if (databaseUrl) return (await pool().query(text, params)).rows as T[];
  return (await (await local()).query<T>(text, params)).rows;
}

// Hold one database connection for the entire operation. Never use pool.query
// inside the callback: statement-level pooling would lose transaction locks.
export async function sqlTransaction<R>(work: (query: typeof sql) => Promise<R>): Promise<R> {
  if (!databaseUrl) {
    return (await local()).transaction(tx =>
      work(async <T>(text: string, params: unknown[] = []) => (await tx.query<T>(text, params)).rows));
  }
  const client = await pool().connect();
  let discard = false;
  try {
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    const result = await work(async <T>(text: string, params: unknown[] = []) =>
      (await client.query(text, params)).rows as T[]);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}

async function startLocal(): Promise<PGlite> {
  const db = new PGlite(process.env.NODE_ENV === "production" ? undefined : ".pglite");
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set((await db.query<{ name: string }>("select name from schema_migrations")).rows.map((row) => row.name));
    const files = (await readdir("migrations").catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files.filter((item) => !done.has(item))) {
      const migration = await readFile(`migrations/${file}`, "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}
