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
