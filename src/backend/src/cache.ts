//==========================================
/// @file       cache.ts
/// @brief      in-memory ttl cache with single-flight loading
//==========================================

interface cache_entry_t<V> {
    value: V;
    expires_at: number;
    weight: number;
}

export class TTLCache<V> {
    private map = new Map<string, cache_entry_t<V>>();
    private total_weight = 0;

    constructor(private max_entries: number = 500, private max_weight: number = Infinity) {}

    public get(key: string): V | undefined {
        const entry = this.map.get(key);

        if (!entry)
            return undefined;

        if (entry.expires_at <= Date.now()) {
            this.remove(key);
            return undefined;
        }

        // refresh recency for LRU eviction
        this.map.delete(key);
        this.map.set(key, entry);

        return entry.value;
    }

    public set(key: string, value: V, ttl_ms: number, weight: number = 0): void {
        if (ttl_ms <= 0)
            return;

        this.remove(key);
        this.map.set(key, { value, expires_at: Date.now() + ttl_ms, weight });
        this.total_weight += weight;

        while (this.map.size > this.max_entries || this.total_weight > this.max_weight) {
            const oldest = this.map.keys().next().value;
            if (oldest === undefined)
                break;
            this.remove(oldest);
        }
    }

    public delete(key: string): void {
        this.remove(key);
    }

    public invalidate_prefix(prefix: string): void {
        for (const key of [...this.map.keys()])
            if (key.startsWith(prefix))
                this.remove(key);
    }

    public clear(): void {
        this.map.clear();
        this.total_weight = 0;
    }

    private remove(key: string): void {
        const entry = this.map.get(key);

        if (!entry)
            return;

        this.map.delete(key);
        this.total_weight -= entry.weight;
    }
}

export class CachedStore<V> {
    private cache: TTLCache<V>;
    private in_flight = new Map<string, Promise<V | undefined>>();

    constructor(max_entries: number = 500, max_weight: number = Infinity) {
        this.cache = new TTLCache<V>(max_entries, max_weight);
    }

    public get(key: string): V | undefined {
        return this.cache.get(key);
    }

    public set(key: string, value: V, ttl_ms: number, weight: number = 0): void {
        this.cache.set(key, value, ttl_ms, weight);
    }

    public delete(key: string): void {
        this.cache.delete(key);
    }

    public invalidate_prefix(prefix: string): void {
        this.cache.invalidate_prefix(prefix);
    }

    public clear(): void {
        this.cache.clear();
    }

    /**
     * @brief   returns the cached value or loads it once (concurrent callers share one load)
     * @remarks undefined loader results are never cached
     */
    public async get_or_set(
        key: string,
        ttl_ms: number,
        loader: () => Promise<V | undefined>,
        weight: (value: V) => number = () => 0
    ): Promise<V | undefined> {
        const hit = this.cache.get(key);
        if (hit !== undefined)
            return hit;

        const pending = this.in_flight.get(key);
        if (pending)
            return pending;

        const promise = (async () => {
            try {
                const value = await loader();
                if (value !== undefined)
                    this.cache.set(key, value, ttl_ms, weight(value));
                return value;
            } finally {
                this.in_flight.delete(key);
            }
        })();

        this.in_flight.set(key, promise);
        return promise;
    }
}

export function matches_etag(if_none_match: string | null, etag: string): boolean {
    if (!if_none_match)
        return false;

    return if_none_match.split(",").some(tag => {
        const trimmed = tag.trim();
        return trimmed === "*" || trimmed === etag || trimmed.replace(/^W\//, "") === etag;
    });
}
