type Entry<T> = { at: number; value: T };

const store = new Map<string, Entry<unknown>>();

const pending = new Map<string, Promise<unknown>>();

export async function cached<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const current = pending.get(key);
  if (current) return current as Promise<T>;
  const request = Promise.resolve().then(loader);
  pending.set(key, request);
  try {
    const value = await request;
    store.set(key, { at: Date.now(), value });
    return value;
  } finally {
    pending.delete(key);
  }
}

export function peekCache<T>(key: string): T | null {
  const hit = store.get(key) as Entry<T> | undefined;
  return hit ? hit.value : null;
}
