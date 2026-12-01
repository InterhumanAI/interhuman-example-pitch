"use client";

import { newClientRequestId } from "@interhumanai/sdk";

import { getConsentForSubmission } from "@/lib/consent";
import { analyzeRecordingAsJob } from "@/lib/interhuman/upload-job";
import type { PitchAnalyzeApiResponse } from "@/types/pitch-api";

export type { PitchAnalyzeApiResponse };

export type StreamingAnalysisCallbacks = {
  /** The recording is being uploaded to Interhuman. */
  onStreaming?: () => void;
  /** The upload job is queued or running. */
  onConnecting?: () => void;
  /** The job finished; the server is scoring it. */
  onProcessing?: () => void;
  onError?: (message: string) => void;
};

export type SubmitPitchAnalysisMeta = {
  blob: Blob;
  duration: number;
  mode: string;
  videoId?: string;
  userName?: string;
  questionId?: string;
  onStreamCallbacks?: StreamingAnalysisCallbacks;
};

/**
 * Analyze a finished recording (a saved video, or a take whose live stream
 * failed) as an Inter-2 upload job, then have the server score it.
 *
 * The browser uploads the file straight to Interhuman with an upload-scoped
 * client token, so this app's servers never receive the recording. The server
 * then reads the finished job by id with the API key: the score is built from
 * what the API returned, not from analysis the browser could have altered.
 */
export async function submitPitchAnalysis(
  meta: SubmitPitchAnalysisMeta,
): Promise<PitchAnalyzeApiResponse> {
  const { blob, duration, mode, userName, questionId, onStreamCallbacks } = meta;
  const clientRequestId = `pitch-${newClientRequestId()}`;

  let jobId: string;
  try {
    ({ jobId } = await analyzeRecordingAsJob({
      blob,
      clientRequestId,
      onStatus: (status) => {
        if (status === "uploading") onStreamCallbacks?.onStreaming?.();
        else onStreamCallbacks?.onConnecting?.();
      },
    }));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Analysis failed";
    onStreamCallbacks?.onError?.(message);
    throw err instanceof Error ? err : new Error(message);
  }

  onStreamCallbacks?.onProcessing?.();

  const res = await fetch("/api/pitch/analyze", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jobId,
      clientRequestId,
      duration,
      mode,
      userName: userName ?? null,
      questionId: questionId ?? null,
      consent: getConsentForSubmission(),
    }),
  });

  if (!res.ok) {
    let message = `Analysis failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      /* keep default */
    }
    onStreamCallbacks?.onError?.(message);
    throw new Error(message);
  }

  return (await res.json()) as PitchAnalyzeApiResponse;
}
