import { InterhumanApiError } from "@interhumanai/sdk";

/**
 * When to retry an upload job submit. No relative imports, so it also runs
 * under `node --test`.
 */

function jitterMs(): number {
  return 1000 + Math.random() * 2000;
}

/**
 * The longest wait between submit attempts; a longer `Retry-After` is
 * clamped to it. Three waits of this length still leave the 900 s upload
 * token enough life for the submit and every status poll.
 */
export const MAX_RETRY_WAIT_MS = 30_000;

/**
 * Quota errors that waiting won't fix within this pitch (ih3003: the key's
 * quota is used up; ih3005: the token's video budget is). Not retried.
 */
const NO_RETRY_CODES = new Set(["ih3003", "ih3005"]);

/** How long to wait before retrying a submit, or null to give up. */
export function retryDelayMs(
  err: unknown,
  attempt: number,
  jitter: () => number = jitterMs,
): number | null {
  if (err instanceof InterhumanApiError) {
    if (err.errorId && NO_RETRY_CODES.has(err.errorId)) return null;
    if (err.retryAfterSeconds !== undefined) {
      const wait = Math.max(0, err.retryAfterSeconds) * 1000;
      return Math.min(wait + jitter(), MAX_RETRY_WAIT_MS);
    }
    // A 5xx without Retry-After (ih1001): back off and resend the same key.
    if (err.status >= 500) return Math.min(2 ** attempt * 1000 + jitter(), MAX_RETRY_WAIT_MS);
    return null;
  }
  // Network failure: the submit may or may not have reached the API. The
  // idempotency key makes resending it safe.
  if (err instanceof TypeError) return Math.min(2 ** attempt * 1000 + jitter(), MAX_RETRY_WAIT_MS);
  return null;
}
