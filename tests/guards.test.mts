import assert from "node:assert/strict";
import { test } from "node:test";

import { InterhumanApiError, Scope } from "@interhumanai/sdk";

import {
  CLIENT_TOKEN_POLICIES,
  MAX_PITCH_SECONDS,
} from "../src/lib/interhuman/limits.ts";
import { MAX_RETRY_WAIT_MS, retryDelayMs } from "../src/lib/interhuman/upload-retry.ts";
import {
  MemoryRateLimitStore,
  RATE_LIMITS,
  checkRateLimit,
  clientIp,
  ipKey,
  rateLimitResponse,
} from "../src/lib/rate-limit.ts";
import {
  MAX_AUDIO_BYTES,
  allowedOrigins,
  isAllowedOrigin,
  readTranscribeRequest,
} from "../src/lib/request-guards.ts";

const ENV = {
  NODE_ENV: "production",
  NEXT_PUBLIC_APP_URL: "https://thepitchpractice.com/",
  VERCEL_URL: "pitch-abc123.vercel.app",
} as unknown as NodeJS.ProcessEnv;
const APP = "https://thepitchpractice.com";

// ---------------------------------------------------------------- origins

test("origins: the app URL and Vercel's deployment URL, normalized to origins", () => {
  assert.deepEqual(
    [...allowedOrigins(ENV)].sort(),
    ["https://pitch-abc123.vercel.app", "https://thepitchpractice.com"],
  );
});

test("origins: this app's origins pass; others, null and lookalikes don't", () => {
  assert.equal(isAllowedOrigin(APP, ENV), true);
  assert.equal(isAllowedOrigin("https://pitch-abc123.vercel.app", ENV), true);
  assert.equal(isAllowedOrigin("https://evil.example", ENV), false);
  assert.equal(isAllowedOrigin("https://thepitchpractice.com.evil.example", ENV), false);
  assert.equal(isAllowedOrigin("http://thepitchpractice.com", ENV), false);
  assert.equal(isAllowedOrigin(null, ENV), false);
  assert.equal(isAllowedOrigin("", ENV), false);
  assert.equal(isAllowedOrigin("null", ENV), false);
});

test("origins: localhost only under next dev", () => {
  assert.equal(isAllowedOrigin("http://localhost:3000", ENV), false);
  const dev = { ...ENV, NODE_ENV: "development" } as NodeJS.ProcessEnv;
  assert.equal(isAllowedOrigin("http://localhost:3000", dev), true);
  assert.equal(isAllowedOrigin("http://127.0.0.1:4000", dev), true);
  assert.equal(isAllowedOrigin("https://localhost.evil.example", dev), false);
});

test("origins: none configured allows nothing in production", () => {
  const env = { NODE_ENV: "production" } as NodeJS.ProcessEnv;
  assert.equal(allowedOrigins(env).size, 0);
  assert.equal(isAllowedOrigin(APP, env), false);
});

// ----------------------------------------------------------- token policy

test("token policy: each purpose gets only its own scope", () => {
  assert.equal(CLIENT_TOKEN_POLICIES.stream.scope, Scope.Stream);
  assert.equal(CLIENT_TOKEN_POLICIES.upload.scope, Scope.Upload);
});

test("token policy: one pitch of video, one session or job at a time, short-lived", () => {
  for (const policy of Object.values(CLIENT_TOKEN_POLICIES)) {
    assert.ok(policy.maxVideoSeconds > MAX_PITCH_SECONDS);
    assert.ok(policy.maxVideoSeconds <= MAX_PITCH_SECONDS + 30);
    assert.equal(policy.maxConcurrent, 1);
    assert.ok(policy.expiresIn >= 60 && policy.expiresIn <= 900);
  }
  assert.ok(CLIENT_TOKEN_POLICIES.stream.maxDurationSeconds! > MAX_PITCH_SECONDS);
});

test("token policy: the upload token outlives three clamped retries and the poll", () => {
  // UPLOAD_POLL_TIMEOUT_MS is 10 min; three waits at the clamp are 90 s.
  assert.ok(CLIENT_TOKEN_POLICIES.upload.expiresIn * 1000 > 10 * 60_000 + 3 * MAX_RETRY_WAIT_MS);
});

// ------------------------------------------------------ transcribe route

function transcribeRequest(opts: {
  origin?: string | null;
  body?: FormData | string;
  contentLength?: string | null;
}): Request {
  const headers = new Headers();
  if (opts.origin !== null) headers.set("origin", opts.origin ?? APP);
  const init: RequestInit = { method: "POST", headers, body: opts.body ?? new FormData() };
  const req = new Request("https://thepitchpractice.com/api/pitch/transcribe", init);
  // Request computes no Content-Length for FormData; set the one a browser would send.
  if (opts.contentLength !== null) {
    Object.defineProperty(req, "headers", {
      value: new Headers([...req.headers, ["content-length", opts.contentLength ?? "1000"]]),
    });
  }
  return req;
}

function audioForm(bytes: number, type = "audio/webm;codecs=opus"): FormData {
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array(bytes)], { type }), "pitch.webm");
  return form;
}

test("transcribe: 403 for another origin, or none", async () => {
  for (const origin of ["https://evil.example", null]) {
    const r = await readTranscribeRequest(transcribeRequest({ origin, body: audioForm(10) }), ENV);
    assert.deepEqual(r, { ok: false, status: 403, error: "Forbidden origin" });
  }
});

test("transcribe: 411 without a Content-Length", async () => {
  const r = await readTranscribeRequest(
    transcribeRequest({ body: audioForm(10), contentLength: null }),
    ENV,
  );
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 411);
});

test("transcribe: 413 when the declared body is over the cap", async () => {
  const r = await readTranscribeRequest(
    transcribeRequest({ body: audioForm(10), contentLength: String(MAX_AUDIO_BYTES + 64 * 1024) }),
    ENV,
  );
  assert.equal(!r.ok && r.status, 413);
});

test("transcribe: 413 when the file itself is over the cap", async () => {
  const r = await readTranscribeRequest(
    transcribeRequest({ body: audioForm(MAX_AUDIO_BYTES + 1), contentLength: "1000" }),
    ENV,
  );
  assert.equal(!r.ok && r.status, 413);
});

test("transcribe: the cap is about 1.5 MB", () => {
  assert.equal(MAX_AUDIO_BYTES, 1.5 * 1024 * 1024);
});

test("transcribe: 415 for a type OpenAI can't transcribe", async () => {
  const r = await readTranscribeRequest(
    transcribeRequest({ body: audioForm(10, "application/pdf") }),
    ENV,
  );
  assert.equal(!r.ok && r.status, 415);
});

test("transcribe: 400 for no audio field, an empty file or a non-multipart body", async () => {
  for (const body of [new FormData(), audioForm(0), "not multipart"]) {
    const r = await readTranscribeRequest(transcribeRequest({ body }), ENV);
    assert.equal(!r.ok && r.status, 400);
  }
});

test("transcribe: a small webm from this app passes", async () => {
  const r = await readTranscribeRequest(transcribeRequest({ body: audioForm(2048) }), ENV);
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.audio.size, 2048);
  assert.equal(r.ok && r.contentType, "audio/webm;codecs=opus");
});

// ------------------------------------------------------------ rate limits

function fromIp(ip: string): Request {
  return new Request("https://thepitchpractice.com/api/interhuman/token", {
    method: "POST",
    headers: { "x-forwarded-for": `${ip}, 10.0.0.1` },
  });
}

test("rate limit: the client IP is the first x-forwarded-for entry", () => {
  assert.equal(clientIp(fromIp("203.0.113.7")), "203.0.113.7");
  assert.equal(
    clientIp(new Request("https://x/", { headers: { "x-real-ip": "198.51.100.2" } })),
    "198.51.100.2",
  );
  assert.equal(clientIp(new Request("https://x/")), "unknown");
});

test("rate limit: one IP is refused past its limit, with Retry-After; another isn't", async () => {
  let now = 1_000_000;
  const store = new MemoryRateLimitStore(() => now);
  const limit = RATE_LIMITS.transcribe.perIp.requests;
  for (let i = 0; i < limit; i++) {
    assert.equal((await checkRateLimit("transcribe", fromIp("203.0.113.7"), store)).allowed, true);
  }
  const res = await rateLimitResponse("transcribe", fromIp("203.0.113.7"), store);
  assert.equal(res?.status, 429);
  const retryAfter = Number(res?.headers.get("retry-after"));
  assert.ok(retryAfter > 0 && retryAfter <= RATE_LIMITS.transcribe.perIp.windowSeconds);
  assert.equal(await rateLimitResponse("transcribe", fromIp("198.51.100.2"), store), null);

  // The window passes.
  now += RATE_LIMITS.transcribe.perIp.windowSeconds * 1000;
  assert.equal(await rateLimitResponse("transcribe", fromIp("203.0.113.7"), store), null);
});

test("rate limit: routes count separately", async () => {
  const store = new MemoryRateLimitStore();
  for (let i = 0; i < RATE_LIMITS.transcribe.perIp.requests; i++) {
    await checkRateLimit("transcribe", fromIp("203.0.113.9"), store);
  }
  assert.equal((await checkRateLimit("transcribe", fromIp("203.0.113.9"), store)).allowed, false);
  assert.equal((await checkRateLimit("token", fromIp("203.0.113.9"), store)).allowed, true);
});

test("rate limit: the global limit applies across IPs", async () => {
  const store = new MemoryRateLimitStore();
  const { requests } = RATE_LIMITS.transcribe.global;
  for (let i = 0; i < requests; i++) {
    const ip = `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;
    assert.equal((await checkRateLimit("transcribe", fromIp(ip), store)).allowed, true);
  }
  assert.equal((await checkRateLimit("transcribe", fromIp("192.0.2.1"), store)).allowed, false);
});

test("rate limit: Vercel's own client-IP header comes first", () => {
  const req = new Request("https://x/", {
    headers: { "x-vercel-forwarded-for": "203.0.113.5", "x-forwarded-for": "198.51.100.9" },
  });
  assert.equal(clientIp(req), "203.0.113.5");
});

test("rate limit: IPv6 clients are keyed by their /64", () => {
  assert.equal(ipKey("203.0.113.7"), "203.0.113.7");
  assert.equal(ipKey("2001:db8:1:2:aaaa::1"), "2001:db8:1:2::/64");
  assert.equal(ipKey("2001:0DB8:0001:0002:ffff:ffff:ffff:ffff"), "2001:db8:1:2::/64");
  assert.equal(ipKey("2001:db8::5"), "2001:db8:0:0::/64");
});

test("rate limit: IPv4-mapped, bracketed, zoned and ported addresses normalize", () => {
  assert.equal(ipKey("::ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(ipKey("::FFFF:5.6.7.8"), "5.6.7.8");
  assert.equal(ipKey("0:0:0:0:0:ffff:9.9.9.9"), "9.9.9.9");
  assert.equal(ipKey("1.2.3.4:5678"), "1.2.3.4");
  assert.equal(ipKey("[2001:db8::1]"), "2001:db8:0:0::/64");
  assert.equal(ipKey("[2001:db8::1]:443"), "2001:db8:0:0::/64");
  assert.equal(ipKey("fe80::1%eth0"), "fe80:0:0:0::/64");
  assert.equal(ipKey("unknown"), "unknown");
});

test("rate limit: addresses in one IPv6 /64 share a limit", async () => {
  const store = new MemoryRateLimitStore();
  for (let i = 0; i < RATE_LIMITS.transcribe.perIp.requests; i++) {
    await checkRateLimit("transcribe", fromIp(`2001:db8:1:2::${(i + 1).toString(16)}`), store);
  }
  assert.equal((await checkRateLimit("transcribe", fromIp("2001:db8:1:2::ffff"), store)).allowed, false);
  assert.equal((await checkRateLimit("transcribe", fromIp("2001:db8:1:3::1"), store)).allowed, true);
});

test("rate limit: refused requests aren't counted", async () => {
  let now = 0;
  const store = new MemoryRateLimitStore(() => now);
  const limit = { requests: 2, windowSeconds: 60 };
  await store.hit("k", limit);
  await store.hit("k", limit);
  for (let i = 0; i < 5; i++) assert.equal((await store.hit("k", limit)).allowed, false);
  now += 60_000;
  assert.equal((await store.hit("k", limit)).allowed, true);
});

test("rate limit: a store failure falls back to counting in memory", async () => {
  const broken = {
    kind: "redis" as const,
    hit: async () => {
      throw new Error("down");
    },
  };
  const original = console.error;
  console.error = () => {};
  try {
    const ip = fromIp("192.0.2.200");
    for (let i = 0; i < RATE_LIMITS.token.perIp.requests; i++) {
      assert.equal((await checkRateLimit("token", ip, broken)).allowed, true);
    }
    assert.equal((await checkRateLimit("token", ip, broken)).allowed, false);
  } finally {
    console.error = original;
  }
});

// ----------------------------------------------------------- upload retry

function apiError(status: number, errorId: string, retryAfterSeconds?: number) {
  return new InterhumanApiError({ status, body: { error_id: errorId }, retryAfterSeconds });
}
const noJitter = () => 0;

test("upload retry: Retry-After is honored, and clamped to 30 s", () => {
  assert.equal(retryDelayMs(apiError(503, "ih1002", 5), 1, noJitter), 5000);
  assert.equal(retryDelayMs(apiError(429, "ih3001", 3600), 1, noJitter), MAX_RETRY_WAIT_MS);
  assert.equal(MAX_RETRY_WAIT_MS, 30_000);
});

test("upload retry: a used-up quota (ih3003, ih3005) isn't retried, even with Retry-After", () => {
  assert.equal(retryDelayMs(apiError(429, "ih3003", 60), 1, noJitter), null);
  assert.equal(retryDelayMs(apiError(429, "ih3005"), 1, noJitter), null);
});

test("upload retry: 5xx and network failures back off; other 4xx don't retry", () => {
  assert.equal(retryDelayMs(apiError(500, "ih1001"), 2, noJitter), 4000);
  assert.equal(retryDelayMs(apiError(500, "ih1001"), 10, noJitter), MAX_RETRY_WAIT_MS);
  assert.equal(retryDelayMs(new TypeError("fetch failed"), 1, noJitter), 2000);
  assert.equal(retryDelayMs(apiError(400, "ih4002"), 1, noJitter), null);
});
