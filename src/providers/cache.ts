type Entry<T> = { value: T; expiresAt: number };

export class TtlCache<T> {
  private readonly values = new Map<string, Entry<T>>();
  private readonly pending = new Map<string, Promise<T>>();

  constructor(private readonly ttlMs: number, private readonly maxEntries = 100) {}

  async getOrLoad(key: string, load: () => Promise<T>): Promise<T> {
    const normalizedKey = key.trim().toLocaleLowerCase();
    const existing = this.values.get(normalizedKey);
    if (existing && existing.expiresAt > Date.now()) return existing.value;
    const inFlight = this.pending.get(normalizedKey);
    if (inFlight) return inFlight;
    const promise = load().then((value) => {
      this.values.set(normalizedKey, { value, expiresAt: Date.now() + this.ttlMs });
      this.prune();
      return value;
    }).finally(() => this.pending.delete(normalizedKey));
    this.pending.set(normalizedKey, promise);
    return promise;
  }

  private prune() {
    const now = Date.now();
    for (const [key, entry] of this.values) if (entry.expiresAt <= now) this.values.delete(key);
    while (this.values.size > this.maxEntries) this.values.delete(this.values.keys().next().value!);
  }
}
