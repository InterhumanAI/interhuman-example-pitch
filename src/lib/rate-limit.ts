import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

/**
 * Rate limits for the routes that spend the developer's credentials: the
 * Interhuman token mint, OpenAI transcription, and the scoring routes (which
 * call OpenAI when there's a transcript).
 *
 * The origin check on those routes only stops cross-site browser use; a
 * script can forge `Origin`. These limits bound what any one client, and all
 * clients together, can spend.
 *
 * Each route has a per-IP limit and a global daily limit. With Upstash Redis
 * configured (`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, or the
 * `KV_REST_API_URL` and `KV_REST_API_TOKEN` that Vercel's Upstash integration
 * sets), the counts are shared by every serverless instance. Without it, each
 * instance counts on its own in memory: fine for local development, but on a
 * serverless host every new instance starts from zero, so set up Redis for a
 * public deployment.
 */

export type RateLimitedRoute = "token" | "transcribe" | "score";

interface Limit {
  /** Requests allowed per window. */
  requests: number;
  windowSeconds: number;
}

/**
 * One pitch mints one or two tokens (two if the live stream reconnects or an
 * upload job is resubmitted), transcribes once and scores once.
 */
export const RATE_LIMITS: Record<RateLimitedRoute, { perIp: Limit; global: Limit }> = {
  token: {
    perIp: { requests: 20, windowSeconds: 10 * 60 },
    global: { requests: 2000, windowSeconds: 24 * 60 * 60 },
  },
  transcribe: {
    perIp: { requests: 10, windowSeconds: 10 * 60 },
    global: { requests: 500, windowSeconds: 24 * 60 * 60 },
  },
  score: {
    perIp: { requests: 10, windowSeconds: 10 * 60 },
    global: { requests: 1000, windowSeconds: 24 * 60 * 60 },
  },
};

export interface RateLimitDecision {
  allowed: boolean;
  /** Seconds until the caller may try again, when refused. */
  retryAfterSeconds: number;
}

export interface RateLimitStore {
  readonly kind: "redis" | "memory";
  hit(key: string, limit: Limit): Promise<RateLimitDecision>;
}

/** Fixed-window counts in this process's memory. */
export class MemoryRateLimitStore implements RateLimitStore {
  readonly kind = "memory" as const;
  private readonly windows = new Map<string, { count: number; resetAt: number }>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  async hit(key: string, limit: Limit): Promise<RateLimitDecision> {
    const now = this.now();
    if (this.windows.size > 10_000) {
      this.windows.forEach((w, k) => {
        if (w.resetAt <= now) this.windows.delete(k);
      });
    }
    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + limit.windowSeconds * 1000 };
      this.windows.set(key, window);
    }
    window.count++;
    const allowed = window.count <= limit.requests;
    return {
      allowed,
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((window.resetAt - now) / 1000)),
    };
  }
}

/** Sliding-window counts in Upstash Redis, shared by every instance. */
class RedisRateLimitStore implements RateLimitStore {
  readonly kind = "redis" as const;
  private readonly limiters = new Map<string, Ratelimit>();
  private readonly redis: Redis;

  constructor(redis: Redis) {
    this.redis = redis;
  }

  async hit(key: string, limit: Limit): Promise<RateLimitDecision> {
    const id = `${limit.requests}/${limit.windowSeconds}`;
    let limiter = this.limiters.get(id);
    if (!limiter) {
      limiter = new Ratelimit({
        redis: this.redis,
        limiter: Ratelimit.slidingWindow(limit.requests, `${limit.windowSeconds} s`),
        prefix: "pitch-practice:rl",
        // If Redis doesn't answer within 2 s, let the request through rather
        // than take the app down with it.
        timeout: 2000,
      });
      this.limiters.set(id, limiter);
    }
    const { success, reset } = await limiter.limit(key);
    return {
      allowed: success,
      retryAfterSeconds: success ? 0 : Math.max(1, Math.ceil((reset - Date.now()) / 1000)),
    };
  }
}

let defaultStore: RateLimitStore | null = null;

/** Upstash Redis when it's configured, else this instance's memory. */
export function rateLimitStore(env: NodeJS.ProcessEnv = process.env): RateLimitStore {
  if (defaultStore) return defaultStore;
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (url && token) {
    defaultStore = new RedisRateLimitStore(new Redis({ url, token }));
  } else {
    if (env.VERCEL_ENV === "production") {
      console.warn(
        "[rate-limit] No Upstash Redis configured (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN): " +
          "rate limits are per serverless instance only.",
      );
    }
    defaultStore = new MemoryRateLimitStore();
  }
  return defaultStore;
}

/**
 * The caller's IP. On Vercel, `x-forwarded-for` is set by the platform (a
 * client's own value is overwritten), and its first entry is the client.
 */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first) return first;
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Count one request to `route` against its per-IP and global limits. Returns
 * the decision; a refused request isn't counted against the global limit.
 * A store failure lets the request through (and is logged).
 */
export async function checkRateLimit(
  route: RateLimitedRoute,
  request: Request,
  store: RateLimitStore = rateLimitStore(),
): Promise<RateLimitDecision> {
  const limits = RATE_LIMITS[route];
  try {
    const perIp = await store.hit(`${route}:ip:${clientIp(request)}`, limits.perIp);
    if (!perIp.allowed) return perIp;
    return await store.hit(`${route}:global`, limits.global);
  } catch (err) {
    console.error("[rate-limit] check failed; allowing the request", err);
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

/**
 * The 429 response for a refused request, or null when it may go ahead.
 * Route handlers return it as is.
 */
export async function rateLimitResponse(
  route: RateLimitedRoute,
  request: Request,
  store?: RateLimitStore,
): Promise<Response | null> {
  const decision = await checkRateLimit(route, request, store);
  if (decision.allowed) return null;
  return Response.json(
    { error: "Too many requests. Please wait a few minutes and try again.", code: "rate_limited" },
    {
      status: 429,
      headers: {
        "cache-control": "no-store",
        "retry-after": String(decision.retryAfterSeconds),
      },
    },
  );
}
