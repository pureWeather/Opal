/** 固定容量的 LRU 缓存，基于 Map 插入顺序维护热点。 */
export class LruCache<K, V> {
  private readonly map = new Map<K, V>();
  private readonly maxSize: number;

  constructor(maxSize: number) {
    this.maxSize = maxSize;
  }

  get size(): number {
    return this.map.size;
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  peek(key: K): V | undefined {
    return this.map.get(key);
  }

  get(key: K): V | undefined {
    const value = this.map.get(key);
    if (value === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key: K, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.maxSize) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  entries(): IterableIterator<[K, V]> {
    return this.map.entries();
  }
}

/** 带并发请求去重的 LRU 异步缓存，失败结果不会被缓存。 */
export class AsyncDedupeCache<K, V> {
  private readonly cache: LruCache<K, V>;
  private readonly inFlight = new Map<K, Promise<V>>();

  constructor(maxSize: number) {
    this.cache = new LruCache<K, V>(maxSize);
  }

  get(key: K): V | undefined {
    return this.cache.get(key);
  }

  peek(key: K): V | undefined {
    return this.cache.peek(key);
  }

  has(key: K): boolean {
    return this.cache.has(key);
  }

  set(key: K, value: V): void {
    this.cache.set(key, value);
  }

  delete(key: K): void {
    this.cache.delete(key);
    this.inFlight.delete(key);
  }

  clear(): void {
    this.cache.clear();
    this.inFlight.clear();
  }

  getOrLoad(key: K, loader: () => Promise<V>, force = false): Promise<V> {
    if (!force) {
      const hit = this.cache.get(key);
      if (hit !== undefined) return Promise.resolve(hit);
      const pending = this.inFlight.get(key);
      if (pending) return pending;
    }

    const req = loader()
      .then((value) => {
        this.cache.set(key, value);
        return value;
      })
      .finally(() => {
        if (this.inFlight.get(key) === req) this.inFlight.delete(key);
      });

    this.inFlight.set(key, req);
    return req;
  }
}
