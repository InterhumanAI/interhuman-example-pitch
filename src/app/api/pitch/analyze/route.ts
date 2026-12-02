import "server-only";

import { InterhumanApiError, InterhumanClient } from "@interhumanai/sdk";
import { NextResponse } from "next/server";

import { completePitchAnalysis } from "@/lib/complete-pitch-analysis";
import { getInterhumanApiKey } from "@/lib/interhuman";
import { analysisFromUploadJob } from "@/lib/interhuman/analysis";
import { checkRateLimit } from "@/lib/rate-limit";
import { isAllowedOrigin } from "@/lib/request-guards";
import {
  contentScoreFromTranscript,
  isContentScoringEnabled,
} from "@/lib/transcribe-pitch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface AnalyzePayload {
  /** The completed `POST /v2/upload/analyze` job the browser submitted. */
  jobId?: string;
  /** The `X-Client-Request-Id` the browser's requests for this pitch carried. */
  clientRequestId?: string | null;
  duration?: number;
  mode?: string;
  /** From /api/pitch/transcribe, when content scoring is on. */
  transcript?: string | null;
  userName?: string | null;
  questionId?: string | null;
  /** Consent record captured client-side before recording started — see src/lib/consent.ts. */
  consent?: { version: number; acceptedAt: string } | null;
}

const JOB_ID = /^[A-Za-z0-9_-]{1,128}$/;
const PRINTABLE_ASCII = /^[\x20-\x7e]{1,256}$/;
/** Upload token lifetime (900 s) plus scoring slack. */
const MAX_JOB_AGE_MS = 20 * 60_000;

/**
 * Score a recording the browser analyzed as an Inter-2 upload job.
 *
 * The browser uploads the recording straight to Interhuman, so no media
 * reaches this route: it only reads the finished job back with the API key
 * (`GET /v2/upload/jobs/{job_id}`) and scores that result, so the score never
 * rests on analysis values the browser sent. (It does not stop a caller from
 * scoring the same fresh job twice; the live path's /api/pitch/score trusts
 * the browser's analysis outright.)
 */
export async function POST(request: Request) {
  let payload: AnalyzePayload;
  try {
    payload = (await request.json()) as AnalyzePayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const jobId = payload.jobId;
  if (!jobId || !JOB_ID.test(jobId)) {
    return NextResponse.json({ error: "jobId required" }, { status: 400 });
  }

  const duration = Number(payload.duration);
  if (!Number.isFinite(duration) || duration <= 0) {
    return NextResponse.json({ error: "duration required" }, { status: 400 });
  }

  const clientRequestId =
    payload.clientRequestId && PRINTABLE_ASCII.test(payload.clientRequestId)
      ? payload.clientRequestId
      : undefined;
  const mode = payload.mode || "free_pitch";

  let apiKey: string;
  try {
    apiKey = getInterhumanApiKey();
  } catch {
    return NextResponse.json({ error: "INTERHUMAN_API_KEY is not set" }, { status: 500 });
  }

  const client = new InterhumanClient({ accessToken: apiKey, clientRequestId });

  let job;
  try {
    job = await client.upload.getJob(jobId);
  } catch (err) {
    if (err instanceof InterhumanApiError) {
      console.error("[/api/pitch/analyze] job read failed", {
        status: err.status,
        code: err.errorId,
        correlationId: err.correlationId,
        clientRequestId: err.clientRequestId,
      });
      if (err.errorId === "ih4021") {
        return NextResponse.json(
          { error: "That analysis has expired or doesn't exist. Please analyze again." },
          { status: 404 },
        );
      }
      return NextResponse.json(
        { error: "Couldn't read the analysis. Please try again." },
        { status: 502 },
      );
    }
    console.error("[/api/pitch/analyze] job read failed", err);
    return NextResponse.json({ error: "Couldn't read the analysis." }, { status: 502 });
  }

  // Only score fresh jobs: a job stays readable for 24 h, and this demo has
  // no record of which jobs it already scored.
  const ageMs = Date.now() - Date.parse(job.created_at);
  if (!(ageMs < MAX_JOB_AGE_MS)) {
    return NextResponse.json(
      { error: "That analysis is too old to score. Please analyze again." },
      { status: 410 },
    );
  }

  if (job.status !== "completed" || !job.result) {
    return NextResponse.json(
      { error: `The analysis isn't complete (${job.status}).` },
      { status: 409 },
    );
  }

  try {
    const analysis = analysisFromUploadJob(job.result);
    // The job measured the file itself; prefer that to the client's timer.
    const scoredDuration =
      job.result.duration_seconds > 0 ? job.result.duration_seconds : duration;
    const content = await contentScoreFromTranscript({
      transcript: await transcriptToScore(request, payload.transcript),
      durationSeconds: scoredDuration,
      mode,
    });
    const result = await completePitchAnalysis({
      analysis,
      duration: scoredDuration,
      mode,
      userName: payload.userName ?? null,
      questionId: payload.questionId ?? null,
      consent: payload.consent ?? null,
      content,
    });
    return NextResponse.json({
      ...result,
      contentScoringEnabled: isContentScoringEnabled(),
    });
  } catch (err) {
    console.error("[/api/pitch/analyze] scoring failed", err);
    const message = err instanceof Error ? err.message : "Analysis failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

/**
 * The transcript to content-score, or null to score delivery alone. Only this
 * app's pages get a content score; that stops cross-site browser use only (a
 * script can forge Origin), so a pitch with a transcript is also counted
 * against the "score" rate limit, and one past it is scored on delivery alone
 * rather than refused. Other origins aren't counted.
 */
async function transcriptToScore(
  request: Request,
  transcript: string | null | undefined,
): Promise<string | null> {
  if (!transcript || !isContentScoringEnabled()) return null;
  if (!isAllowedOrigin(request.headers.get("origin"))) return null;
  const { allowed } = await checkRateLimit("score", request);
  return allowed ? transcript : null;
}
