// Courtesy limits only. Firebase App Check and server quotas must enforce abuse
// protection; client storage/code can always be changed by its owner.
type Bucket = 'cloud' | 'image' | 'weather';
type Policy = readonly { max: number; windowMs: number }[];
export const REQUEST_LIMITS: Record<Bucket, Policy> = {
  cloud: [{ max: 6, windowMs: 60_000 }, { max: 60, windowMs: 3_600_000 }],
  image: [{ max: 2, windowMs: 60_000 }, { max: 10, windowMs: 3_600_000 }],
  weather: [{ max: 30, windowMs: 60_000 }, { max: 300, windowMs: 3_600_000 }],
};
export class RequestLimitError extends Error {
  readonly code = 'RATE_LIMITED';
  constructor(readonly retryAfterSeconds: number) {
    super(`Too many requests. Try again in ${retryAfterSeconds} seconds. No automatic retry was sent.`);
  }
}
const KEY = 'wardrobe-request-limits-v1';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
export function createRequestLimiter(storage: () => Store | undefined, now = Date.now) {
  let memory: Partial<Record<Bucket, number[]>> = {};
  return (buckets: readonly Bucket[]) => {
    let store: Store | undefined;
    try { store = storage(); } catch { /* Blocked storage uses this tab's memory. */ }
    const time = now();
    let persisted: Partial<Record<Bucket, number[]>> = {};
    try {
      const raw = store?.getItem(KEY);
      if (raw && raw.length <= 20_000) persisted = JSON.parse(raw) ?? {};
    } catch { /* Keep the in-memory budget if storage is corrupt or unavailable. */ }
    const next: Partial<Record<Bucket, number[]>> = {};
    for (const key of Object.keys(REQUEST_LIMITS) as Bucket[]) {
      const values = Array.isArray(persisted[key]) ? persisted[key] : [];
      // Keep duplicate timestamps: simultaneous sends each consume a slot.
      const valid = (values: number[]) => values.filter(value => Number.isFinite(value) && value > time - 3_600_000 && value <= time).slice(-300);
      const saved = valid(values);
      const local = valid(memory[key] ?? []);
      next[key] = saved.length >= local.length ? saved : local;
    }
    let wait = 0;
    for (const key of new Set(buckets)) for (const rule of REQUEST_LIMITS[key]) {
      const recent = next[key]!.filter(value => value > time - rule.windowMs).sort((a, b) => a - b);
      if (recent.length >= rule.max) wait = Math.max(wait, recent[recent.length - rule.max] + rule.windowMs - time);
    }
    if (wait > 0) throw new RequestLimitError(Math.max(1, Math.ceil(wait / 1000)));
    for (const key of new Set(buckets)) next[key]!.push(time);
    memory = next;
    try { store?.setItem(KEY, JSON.stringify(next)); } catch { /* Keep tab-local budget. */ }
  };
}
const consume = createRequestLimiter(() => globalThis.localStorage);
// Serialize the budget update across tabs. Never queue a network send or retry.
export async function limitRequest(buckets: readonly Bucket[], signal?: AbortSignal): Promise<void> {
  const check = () => { signal?.throwIfAborted(); consume(buckets); };
  signal?.throwIfAborted();
  if (typeof window !== 'undefined' && globalThis.navigator?.locks) await navigator.locks.request(KEY, { ...(signal ? { signal } : {}) }, check);
  else check();
  signal?.throwIfAborted();
}
