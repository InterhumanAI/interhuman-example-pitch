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
 * Per-IP limits are generous because a demo is often shown to a room sharing
 * one IP (an office or event network). One pitch mints one or two tokens (two if the live stream reconnects or an
 * upload job is resubmitted), transcribes once and scores once.
 */
export const RATE_LIMITS: Record<RateLimitedRoute, { perIp: Limit; global: Limit }> = {
  token: {
    perIp: { requests: 30, windowSeconds: 10 * 60 },
    global: { requests: 2000, windowSeconds: 24 * 60 * 60 },
  },
  transcribe: {
    perIp: { requests: 20, windowSeconds: 10 * 60 },
    global: { requests: 500, windowSeconds: 24 * 60 * 60 },
  },
  // Counted only for a pitch with a transcript (the OpenAI content score); a
  // refused one is scored on delivery alone rather than turned away.
  score: {
    perIp: { requests: 20, windowSeconds: 10 * 60 },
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
    // Like the Redis sliding window, a refused request isn't counted.
    const allowed = window.count < limit.requests;
    if (allowed) window.count++;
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
        // If Redis doesn't answer within 2 s, count in this instance's memory
        // (see checkRateLimit) rather than wait on it.
        timeout: 2000,
      });
      this.limiters.set(id, limiter);
    }
    const { success, reset, reason } = await limiter.limit(key);
    // Redis didn't answer in time: let the caller count in memory instead.
    if (reason === "timeout") throw new Error("Upstash rate limit timed out");
    return {
      allowed: success,
      retryAfterSeconds: success ? 0 : Math.max(1, Math.ceil((reset - Date.now()) / 1000)),
    };
  }
}

let defaultStore: RateLimitStore | null = null;
/** Used when the Redis store errors, so a broken Redis never turns limits off. */
const errorFallbackStore = new MemoryRateLimitStore();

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
 * The caller's IP, as the platform reports it. On Vercel,
 * `x-vercel-forwarded-for`, `x-real-ip` and `x-forwarded-for` are all set by
 * the platform (a client's own values are overwritten). Behind another proxy
 * or under a bare `next start`, a client can set these headers itself, so the
 * per-IP limits are only as trustworthy as the host (the global limits still
 * hold).
 */
export function clientIp(request: Request): string {
  for (const header of ["x-vercel-forwarded-for", "x-real-ip", "x-forwarded-for"]) {
    const first = request.headers.get(header)?.split(",")[0]?.trim();
    if (first) return first;
  }
  return "unknown";
}

/**
 * The rate-limit key for an IP. An IPv6 client usually holds a whole /64, so
 * IPv6 addresses are keyed by their /64 prefix; IPv4 by the full address.
 */
export function ipKey(raw: string): string {
  let ip = raw.trim().toLowerCase();
  // "[2001:db8::1]:443" or "[2001:db8::1]" → "2001:db8::1"
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(ip);
  if (bracketed) ip = bracketed[1];
  ip = ip.replace(/%.*$/, ""); // zone id
  // IPv4, maybe with a port ("1.2.3.4:5678") or IPv4-mapped ("::ffff:1.2.3.4").
  const v4 = /^(?:(?:0{0,4}:){0,5}ffff:|::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/.exec(ip);
  if (v4) return v4[1];
  if (!ip.includes(":") || !/^[0-9a-f:]+$/.test(ip)) return ip;
  const [head, tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const full = ip.includes("::")
    ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
    : left;
  return `${full
    .slice(0, 4)
    .map((h) => h.replace(/^0+(?=.)/, "") || "0")
    .join(":")}::/64`;
}

/**
 * Count one request to `route` against its per-IP and global limits. A
 * request the per-IP limit refuses isn't counted against the global limit; one
 * the global limit refuses has still used a per-IP slot. If the store errors
 * (say, a wrong Redis token), this instance's memory counts instead.
 */
export async function checkRateLimit(
  route: RateLimitedRoute,
  request: Request,
  store: RateLimitStore = rateLimitStore(),
): Promise<RateLimitDecision> {
  const limits = RATE_LIMITS[route];
  const check = async (s: RateLimitStore) => {
    const perIp = await s.hit(`${route}:ip:${ipKey(clientIp(request))}`, limits.perIp);
    if (!perIp.allowed) return perIp;
    return s.hit(`${route}:global`, limits.global);
  };
  try {
    return await check(store);
  } catch (err) {
    console.error("[rate-limit] store failed; counting in this instance's memory", err);
    return check(errorFallbackStore);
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
