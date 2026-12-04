/**
 * Request checks shared by the API routes: which origins are this app's, and
 * the validation of an audio upload for content scoring.
 *
 * What the origin check does and doesn't do: browsers set `Origin` themselves,
 * so it stops other websites from using these routes from their visitors'
 * browsers. It does NOT stop a script or `curl`, which can send any `Origin`
 * header. The per-IP and global rate limits (src/lib/rate-limit.ts) are what
 * bound that use.
 *
 * This module has no runtime imports, so it also runs under `node --test`.
 */

function originOf(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withScheme).origin;
  } catch {
    return null;
  }
}

/**
 * The browser origins this app runs on: `NEXT_PUBLIC_APP_URL` and the URLs
 * Vercel gives the deployment. Under `next dev`, localhost on any port is
 * allowed too (see isAllowedOrigin).
 */
export function allowedOrigins(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const origins = new Set<string>();
  for (const candidate of [
    env.NEXT_PUBLIC_APP_URL,
    env.VERCEL_PROJECT_PRODUCTION_URL,
    env.VERCEL_BRANCH_URL,
    env.VERCEL_URL,
  ]) {
    const origin = originOf(candidate);
    if (origin) origins.add(origin);
  }
  return origins;
}

/** Under `next dev`, any localhost port is this app. */
function isLocalDevOrigin(origin: string, env: NodeJS.ProcessEnv): boolean {
  if (env.NODE_ENV !== "development") return false;
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === "http:" && (hostname === "localhost" || hostname === "127.0.0.1");
  } catch {
    return false;
  }
}

/**
 * Whether `origin` is one of this app's pages. Blocks cross-site browser use
 * only; see the note at the top of this file.
 */
export function isAllowedOrigin(
  origin: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!origin) return false;
  return allowedOrigins(env).has(origin) || isLocalDevOrigin(origin, env);
}

/**
 * The largest audio file /api/pitch/transcribe accepts. A 180 s take of the
 * browser's audio-only recording (~32 kbps Opus) is about 0.7 MB; 1.5 MB
 * leaves room for a higher bitrate while bounding what one request can spend.
 */
export const MAX_AUDIO_BYTES = 1.5 * 1024 * 1024;
/** Multipart framing on top of the file itself. */
const MULTIPART_OVERHEAD_BYTES = 16 * 1024;
const AUDIO_TYPE = /^(audio\/(webm|mp4|m4a|ogg|mpeg|wav)|video\/(webm|mp4))(;.*)?$/i;

export type TranscribeRequestResult =
  | { ok: true; audio: Blob; contentType: string }
  | { ok: false; status: number; error: string };

/**
 * Validate a transcription request (multipart field `audio`) before any of it
 * reaches OpenAI: this app's origin, a declared and small enough body, and an
 * audio type OpenAI accepts.
 */
export async function readTranscribeRequest(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): Promise<TranscribeRequestResult> {
  if (!isAllowedOrigin(request.headers.get("origin"), env)) {
    return { ok: false, status: 403, error: "Forbidden origin" };
  }

  // Refuse bodies of unknown length (chunked) too: formData() buffers the
  // whole body before the file size can be checked.
  const header = request.headers.get("content-length");
  const declared = header === null || header.trim() === "" ? NaN : Number(header);
  if (!Number.isFinite(declared) || declared < 0) {
    return { ok: false, status: 411, error: "Content-Length required" };
  }
  if (declared > MAX_AUDIO_BYTES + MULTIPART_OVERHEAD_BYTES) {
    return { ok: false, status: 413, error: "Audio too large" };
  }

  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("audio");
  } catch {
    return { ok: false, status: 400, error: "Expected multipart form data" };
  }
  if (!(file instanceof Blob) || file.size === 0) {
    return { ok: false, status: 400, error: "audio required" };
  }
  if (file.size > MAX_AUDIO_BYTES) {
    return { ok: false, status: 413, error: "Audio too large" };
  }
  const contentType = file.type || "audio/webm";
  if (!AUDIO_TYPE.test(contentType)) {
    return { ok: false, status: 415, error: "Unsupported audio type" };
  }
  return { ok: true, audio: file, contentType };
}
