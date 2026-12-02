import "server-only";

import { NextResponse } from "next/server";

import { completePitchAnalysis } from "@/lib/complete-pitch-analysis";
import { checkRateLimit } from "@/lib/rate-limit";
import { isAllowedOrigin } from "@/lib/request-guards";
import {
  contentScoreFromTranscript,
  isContentScoringEnabled,
} from "@/lib/transcribe-pitch";
import type { InterhumanAnalysisResponse } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface ScorePayload {
  analysis?: InterhumanAnalysisResponse;
  transcript?: string | null;
  duration?: number;
  mode?: string;
  userName?: string | null;
  questionId?: string | null;
  /** Consent record captured client-side before recording started — see src/lib/consent.ts. */
  consent?: { version: number; acceptedAt: string } | null;
}

/**
 * Assemble the final pitch score from an analysis the browser accumulated
 * while streaming the recording live to Inter-2 (`WS /v2/stream/analyze`).
 * The route receives no media: it scores the delivery analysis and, when
 * content scoring is on (OPENAI_API_KEY) and the browser got a transcript from
 * /api/pitch/transcribe, blends in a content score.
 */
export async function POST(request: Request) {
  let payload: ScorePayload;
  try {
    payload = (await request.json()) as ScorePayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const analysis = payload.analysis;
  if (!analysis || !Array.isArray(analysis.signals)) {
    return NextResponse.json({ error: "analysis required" }, { status: 400 });
  }

  const duration = Number(payload.duration);
  if (!Number.isFinite(duration) || duration <= 0) {
    return NextResponse.json({ error: "duration required" }, { status: 400 });
  }

  const mode = payload.mode || "free_pitch";

  // Graceful degradation: content scoring off, no transcript, or any failure
  // → delivery-only.
  const content = await contentScoreFromTranscript({
    transcript: await transcriptToScore(request, payload.transcript),
    durationSeconds: duration,
    mode,
  });

  try {
    const result = await completePitchAnalysis({
      analysis,
      duration,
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
    console.error("[/api/pitch/score] failed", err);
    const message = err instanceof Error ? err.message : "Scoring failed";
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
