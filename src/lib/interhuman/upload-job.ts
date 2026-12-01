"use client";

import {
  InterhumanApiError,
  InterhumanClient,
  UploadJobIncludeFlag,
  UploadJobTimeoutError,
  UploadModel,
  newIdempotencyKey,
  type UploadJob,
} from "@interhumanai/sdk";

import { fetchClientToken } from "@/lib/interhuman/browser-token";
import { UPLOAD_POLL_TIMEOUT_MS } from "@/lib/interhuman/limits";

/**
 * Analyze a finished recording as an Inter-2 upload job
 * (`POST /v2/upload/analyze`), straight from the browser with an
 * upload-scoped client token:
 *
 *   - one idempotency key per file, reused on every retry of its submit, so
 *     a retry after a timeout or 503 never creates a second job;
 *   - retries honor `Retry-After` (503 ih1002, 409 ih4024, 429 ih3001) plus
 *     random jitter;
 *   - the token lives longer than the submit and every status poll.
 *
 * Resolves with the completed job's id; the server reads the job itself with
 * the API key before scoring it.
 */

const MAX_SUBMIT_ATTEMPTS = 4;

const INCLUDE = [
  UploadJobIncludeFlag.Signals,
  UploadJobIncludeFlag.ConversationQualityOverall,
  UploadJobIncludeFlag.ConversationQualityTimeline,
];

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function jitterMs(): number {
  return 1000 + Math.random() * 2000;
}

function filenameFor(blob: Blob): string {
  const type = (blob.type || "video/webm").split(";")[0].trim().toLowerCase();
  return type === "video/mp4" ? "pitch.mp4" : "pitch.webm";
}

/** How long to wait before retrying a submit, or null to give up. */
function retryDelayMs(err: unknown, attempt: number): number | null {
  if (err instanceof InterhumanApiError) {
    if (err.retryAfterSeconds !== undefined) {
      return err.retryAfterSeconds * 1000 + jitterMs();
    }
    // A 5xx without Retry-After (ih1001): back off and resend the same key.
    if (err.status >= 500) return 2 ** attempt * 1000 + jitterMs();
    return null;
  }
  // Network failure: the submit may or may not have reached the API. The
  // idempotency key makes resending it safe.
  if (err instanceof TypeError) return 2 ** attempt * 1000 + jitterMs();
  return null;
}

export class UploadAnalysisError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "UploadAnalysisError";
  }
}

function describe(code: string | undefined, fallback: string): string {
  switch (code) {
    case "ih4007":
    case "ih5006":
      return "The recording is too short to analyze (at least 3 seconds).";
    case "ih4003":
    case "ih4004":
    case "ih3006":
      return "The recording is too long to analyze.";
    case "ih5001":
      return "The recording has no video track to analyze.";
    case "ih5008":
      return "The recording has no audio. Check your microphone and record again.";
    case "ih4002":
    case "ih5002":
    case "ih5003":
      return "This recording's format can't be analyzed. Try recording again.";
    case "ih3003":
    case "ih3005":
      return "The analysis quota for this demo is used up. Try again later.";
    default:
      return fallback;
  }
}

async function submitWithRetries(
  client: InterhumanClient,
  blob: Blob,
  clientRequestId: string,
): Promise<UploadJob> {
  // One key for this file, sent unchanged with every retry of the submit.
  const idempotencyKey = newIdempotencyKey();
  for (let attempt = 1; ; attempt++) {
    try {
      return await client.upload.submit({
        file: blob,
        filename: filenameFor(blob),
        model: UploadModel.Inter2,
        include: INCLUDE,
        idempotencyKey,
        clientRequestId,
      });
    } catch (err) {
      const wait = attempt < MAX_SUBMIT_ATTEMPTS ? retryDelayMs(err, attempt) : null;
      if (wait === null) {
        if (err instanceof InterhumanApiError) {
          console.error("[interhuman] upload submit failed", {
            status: err.status,
            code: err.errorId,
            correlationId: err.correlationId,
            clientRequestId: err.clientRequestId,
          });
          throw new UploadAnalysisError(
            describe(err.errorId, `Upload analysis failed (${err.errorId ?? err.status})`),
            err.errorId,
          );
        }
        throw err;
      }
      await delay(wait);
    }
  }
}

export async function analyzeRecordingAsJob(args: {
  blob: Blob;
  clientRequestId: string;
  onStatus?: (status: "uploading" | "queued" | "running") => void;
}): Promise<{ jobId: string }> {
  const { blob, clientRequestId, onStatus } = args;

  // A job a worker restart interrupted (ih1004) is not resumed: submit the
  // file once more as a new job, with a new key and a new token (each token's
  // video budget and lifetime cover one submit and its polling).
  for (let round = 0; round < 2; round++) {
    const accessToken = await fetchClientToken("upload", clientRequestId);
    const client = new InterhumanClient({ accessToken, clientRequestId });
    onStatus?.("uploading");
    let job = await submitWithRetries(client, blob, clientRequestId);
    onStatus?.(job.status === "running" ? "running" : "queued");

    try {
      job = await client.upload.waitForJob(job, {
        timeoutMs: UPLOAD_POLL_TIMEOUT_MS,
        clientRequestId,
      });
    } catch (err) {
      if (err instanceof UploadJobTimeoutError) {
        throw new UploadAnalysisError("Analysis is taking too long. Please try again later.");
      }
      throw err;
    }

    if (job.status === "completed") return { jobId: job.job_id };

    const code = job.error?.error_id;
    console.error("[interhuman] upload job failed", {
      jobId: job.job_id,
      code,
      correlationId: job.error?.correlation_id,
      clientRequestId,
    });
    if (code === "ih1004" && round === 0) continue;
    throw new UploadAnalysisError(
      describe(code, `Analysis failed (${code ?? "unknown error"})`),
      code,
    );
  }
  throw new UploadAnalysisError("Analysis failed. Please try again.");
}
