import "server-only";

import type { ContentScore } from "@/types";
import { getOpenAIKey, transcribeAudio } from "@/lib/openai/client";
import { buildContentScore } from "@/lib/transcript-scoring";

/**
 * Content scoring: the words of a pitch, scored by OpenAI. It's on only when
 * the developer sets OPENAI_API_KEY (and OPENAI_BASE_URL for the EU
 * endpoint). Every function here degrades gracefully: on any failure, or with
 * no key, it returns null and the pitch scores on delivery only.
 *
 * The audio handed to transcribePitchAudio is held in memory for the one
 * OpenAI request and never stored or logged by this app.
 */

const TRANSCRIBE_MODEL = "whisper-1";
// Below this many characters the transcript is treated as empty/silent and
// content scoring is skipped rather than fed garbage to the LLM.
export const MIN_TRANSCRIPT_CHARS = 15;
// A 3-minute pitch is roughly 500 words (~3,000 characters). Anything far
// longer didn't come from one take; refuse it rather than spend tokens on it.
export const MAX_TRANSCRIPT_CHARS = 8000;

/** Whether the developer turned content scoring on (OPENAI_API_KEY is set). */
export function isContentScoringEnabled(): boolean {
  return !!getOpenAIKey();
}

function filenameFor(contentType: string): string {
  const base = contentType.split(";")[0].trim().toLowerCase();
  if (base === "audio/mp4" || base === "audio/m4a" || base === "video/mp4") return "pitch.m4a";
  if (base === "audio/ogg") return "pitch.ogg";
  return "pitch.webm";
}

/**
 * Transcribe a pitch's audio with OpenAI. Returns the transcript, or null
 * when content scoring is off, the speech is too short, or the request fails.
 * Never throws; never logs the audio or the transcript.
 */
export async function transcribePitchAudio(args: {
  audioBytes: Uint8Array;
  audioContentType: string;
}): Promise<string | null> {
  const apiKey = getOpenAIKey();
  if (!apiKey) return null;

  try {
    const { text } = await transcribeAudio({
      bytes: args.audioBytes,
      filename: filenameFor(args.audioContentType),
      contentType: args.audioContentType,
      apiKey,
      model: TRANSCRIBE_MODEL,
    });
    const transcript = text.trim();
    if (transcript.length < MIN_TRANSCRIPT_CHARS) {
      console.warn("[transcribe-pitch] transcript too short, skipping content score");
      return null;
    }
    return transcript;
  } catch (err) {
    // The error carries OpenAI's status and response body, never the audio.
    console.error(
      "[transcribe-pitch] transcription failed:",
      err instanceof Error ? err.message : "unknown error",
    );
    return null;
  }
}

/**
 * Score what was said. Returns null when content scoring is off, the
 * transcript is missing, too short or too long, or scoring fails.
 *
 * The transcript comes from the browser (via /api/pitch/transcribe), so like
 * the live path's delivery analysis it is trusted as sent: this demo doesn't
 * bind it to the take. Callers should check the request's origin first.
 */
export async function contentScoreFromTranscript(args: {
  transcript: string | null | undefined;
  durationSeconds: number;
  mode: string;
}): Promise<ContentScore | null> {
  const apiKey = getOpenAIKey();
  const transcript = (args.transcript ?? "").trim();
  if (!apiKey || transcript.length < MIN_TRANSCRIPT_CHARS) return null;
  if (transcript.length > MAX_TRANSCRIPT_CHARS) {
    console.warn("[transcribe-pitch] transcript too long, skipping content score");
    return null;
  }

  try {
    return await buildContentScore({
      transcript,
      durationSeconds: args.durationSeconds,
      mode: args.mode,
      apiKey,
    });
  } catch (err) {
    console.error(
      "[transcribe-pitch] content scoring failed:",
      err instanceof Error ? err.message : "unknown error",
    );
    return null;
  }
}
