/**
 * Limits shared by the browser and the token routes. No runtime imports.
 */

/** The longest pitch the recorder allows (free pitch), in seconds. */
export const MAX_PITCH_SECONDS = 180;

/**
 * MediaRecorder timeslice. Each chunk is one binary stream frame, sent in
 * order as the recorder emits it; the API wants at least 3 s of media per
 * chunk (ih5006), so 3 s is the smallest frame worth sending.
 */
export const STREAM_TIMESLICE_MS = 3000;

/**
 * How long the browser polls an upload job before giving up. The upload
 * token lives 900 s (see client-token.ts), comfortably longer than the
 * submit, its retries and this wait together.
 */
export const UPLOAD_POLL_TIMEOUT_MS = 10 * 60_000;

/** What a client token from `/api/interhuman/token` is for. */
export type ClientTokenPurpose = "stream" | "upload";

/** Extra video seconds on top of one pitch, for recorder stop latency. */
export const VIDEO_BUDGET_SLACK_SECONDS = 20;

export interface ClientTokenPolicy {
  /** `interhumanai.stream` or `interhumanai.upload`. */
  scope: "interhumanai.stream" | "interhumanai.upload";
  /** Token lifetime in seconds (the API clamps it to 60–3600). */
  expiresIn: number;
  /** Video the token may analyze, in seconds: one pitch. */
  maxVideoSeconds: number;
  /** Wall-clock cap on one stream session, in seconds. */
  maxDurationSeconds?: number;
  /** Sessions or jobs the token may run at once. */
  maxConcurrent: number;
}

/**
 * What each client token may do. Every token is also locked to the
 * requesting origin (see client-token.ts).
 */
export const CLIENT_TOKEN_POLICIES: Record<ClientTokenPurpose, ClientTokenPolicy> = {
  // One live session: the pitch itself plus the graceful-close drain. If the
  // socket drops, the browser mints a fresh token to reconnect with.
  stream: {
    scope: "interhumanai.stream",
    expiresIn: 300,
    maxVideoSeconds: MAX_PITCH_SECONDS + VIDEO_BUDGET_SLACK_SECONDS,
    maxDurationSeconds: MAX_PITCH_SECONDS + 120,
    maxConcurrent: 1,
  },
  // One upload job: the token must outlive the submit (with its retries) and
  // every status poll until the job is done. See UPLOAD_POLL_TIMEOUT_MS.
  upload: {
    scope: "interhumanai.upload",
    expiresIn: 900,
    maxVideoSeconds: MAX_PITCH_SECONDS + VIDEO_BUDGET_SLACK_SECONDS,
    maxConcurrent: 1,
  },
};
