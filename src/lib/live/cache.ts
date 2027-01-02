type Entry<T> = { at: number; value: T; expiresAt: number };

const store = new Map<string, Entry<unknown>>();

const pending = new Map<string, Promise<unknown>>();

// Keep rejected loads separate from successful samples. In particular, a
// water-level reader may still need peekCache() to label its fallback stale.
const retryDelay = 10_000;
const failures = new Map<string, { retryAt: number; error: unknown }>();

function blockRetries(key: string, error: unknown) {
  const now = Date.now();
  // Fixed delay makes insertion order expiry order. Bound storage even when
  // many distinct station IDs fail together, without scheduling cleanup timers.
  for (const [id, failure] of failures) {
    if (failure.retryAt > now && failures.size < 1024) break;
    failures.delete(id);
  }
  failures.set(key, { retryAt: now + retryDelay, error });
}

export async function cached<T>(key: string, ttlMs: number, loader: () => Promise<T>, expiresAt = Infinity): Promise<T> {
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && Date.now() < hit.expiresAt && Date.now() - hit.at < ttlMs) return hit.value;
  const current = pending.get(key);
  if (current) return current as Promise<T>;
  const failure = failures.get(key);
  if (failure) {
    if (Date.now() < failure.retryAt) throw failure.error;
    failures.delete(key);
  }
  const request = Promise.resolve().then(loader);
  pending.set(key, request);
  try {
    const value = await request;
    store.set(key, { at: Date.now(), value, expiresAt });
    return value;
  } catch (error) {
    blockRetries(key, error);
    throw error;
  } finally {
    pending.delete(key);
  }
}

export function peekCache<T>(key: string): T | null {
  const hit = store.get(key) as Entry<T> | undefined;
  return hit ? hit.value : null;
}

// A response assembled from several cached feeds expires with its oldest
// contributing feed, even when another source has just recovered.
export function cachedAt(key:string) {
  return store.get(key)?.at;
}
