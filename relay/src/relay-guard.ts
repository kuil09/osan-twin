// Keep durable budget mutations ordered, never queue network I/O behind them.
export class StorageQueue {
  private last: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.last.then(task);
    this.last = next.catch(() => undefined);
    return next;
  }
}

export function retryDeadline(value: string | null, now: number, minimum: number) {
  // Some gateways return a delay, others an HTTP date. Do not let malformed
  // values pin a service indefinitely.
  const requested = value && /^\d+$/.test(value)
    ? now + Number(value) * 1000
    : Date.parse(value ?? "");
  return Math.min(now + 86_400_000, Math.max(now + minimum, requested || 0));
}

// Reject excess data while receiving the stream, before allocating its text.
export async function readBounded(res: Response, maximum: number): Promise<string> {
  if (!res.body) return "";
  if (Number(res.headers.get("Content-Length")) > maximum) {
    await res.body.cancel();
    throw Error("Response size exceeded");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) throw Error("Response size exceeded");
      text += decoder.decode(value, { stream: true });
    }
    return (text + decoder.decode()).trim();
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
