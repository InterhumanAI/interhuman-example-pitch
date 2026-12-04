import "server-only";

import { checkRateLimit } from "@/lib/rate-limit";
import { isAllowedOrigin } from "@/lib/request-guards";
import {
  MAX_TRANSCRIPT_CHARS,
  MIN_TRANSCRIPT_CHARS,
  isContentScoringEnabled,
} from "@/lib/transcribe-pitch";

/**
 * The transcript a scoring route should content-score, or null to score the
 * pitch on delivery alone.
 *
 * Only this app's pages get a content score. That stops cross-site browser
 * use only (a script can forge Origin), so a transcript that would be scored
 * is also counted against the "score" rate limit, and one past the limit is
 * scored on delivery alone rather than refused. Other origins, and
 * transcripts that wouldn't be scored anyway, aren't counted.
 */
export async function transcriptToScore(
  request: Request,
  transcript: unknown,
): Promise<string | null> {
  if (typeof transcript !== "string" || !isContentScoringEnabled()) return null;
  const trimmed = transcript.trim();
  if (trimmed.length < MIN_TRANSCRIPT_CHARS || trimmed.length > MAX_TRANSCRIPT_CHARS) return null;
  if (!isAllowedOrigin(request.headers.get("origin"))) return null;
  const { allowed } = await checkRateLimit("score", request);
  return allowed ? trimmed : null;
}
