"use client";

/**
 * Browser side of content scoring. It's on only when the developer set
 * OPENAI_API_KEY on the server; this module asks the server once and, when
 * it's on, sends a take's audio to /api/pitch/transcribe for a transcript.
 * Every failure resolves to "no transcript", so the pitch scores on delivery.
 */

let enabledPromise: Promise<boolean> | null = null;

/** Whether content scoring is on for this deployment (cached per page load). */
export function isContentScoringEnabled(): Promise<boolean> {
  if (!enabledPromise) {
    enabledPromise = fetch("/api/pitch/transcribe", { cache: "no-store" })
      .then(async (res) => (res.ok ? !!((await res.json()) as { enabled?: boolean }).enabled : false))
      .catch(() => false);
  }
  return enabledPromise;
}

/** The audio container MediaRecorder should use for the audio-only track. */
export function getSupportedAudioMimeType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const type of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return null;
}

/**
 * Transcribe one take's audio. Resolves to null when content scoring is off,
 * there's no audio, or anything fails.
 */
export async function transcribeTake(audio: Blob | null | undefined): Promise<string | null> {
  if (!audio || audio.size === 0) return null;
  if (!(await isContentScoringEnabled())) return null;
  try {
    const form = new FormData();
    const ext = audio.type.includes("mp4") ? "m4a" : "webm";
    form.append("audio", audio, `pitch.${ext}`);
    const res = await fetch("/api/pitch/transcribe", { method: "POST", body: form });
    if (!res.ok) return null;
    const body = (await res.json()) as { transcript?: string | null };
    return body.transcript ?? null;
  } catch {
    return null;
  }
}
