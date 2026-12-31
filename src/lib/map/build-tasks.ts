// A browser task boundary lets pending input run before the next CPU slice.
// A Promise.resolve() microtask alone would keep the main thread occupied.
export function yieldMapTask(): Promise<void> {
  const scheduler = (globalThis as typeof globalThis & {scheduler?: {yield?: () => Promise<void>}}).scheduler;
  return scheduler?.yield?.() ?? new Promise(resolve => setTimeout(resolve, 0));
}

// A single generator owns the accumulators and triangle order. Check the
// clock only at coarse boundaries, not on every vertex.
export async function buildInSlices<T>(steps: Generator<void,T>, stopped: () => boolean) {
  let deadline = performance.now() + 18;
  while (!stopped()) {
    const next = steps.next();
    if (next.done) return next.value;
    if (performance.now() >= deadline) {
      await yieldMapTask();
      deadline = performance.now() + 18;
    }
  }
  return null;
}

export function buildImmediately<T>(steps: Generator<void,T>) {
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}
