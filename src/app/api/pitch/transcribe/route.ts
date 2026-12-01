import "server-only";

import { NextResponse } from "next/server";

import { isAllowedOrigin } from "@/lib/interhuman/client-token";
import {
  isContentScoringEnabled,
  transcribePitchAudio,
} from "@/lib/transcribe-pitch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Hosts cap request bodies (Vercel: 4.5 MB); OpenAI caps transcription
 * uploads at 25 MB. A 3-minute take of the browser's audio-only recording
 * (~32 kbps Opus) is under 1 MB.
 */
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const AUDIO_TYPE = /^(audio\/(webm|mp4|m4a|ogg|mpeg|wav)|video\/(webm|mp4))(;.*)?$/i;

const NO_STORE = { "cache-control": "no-store" };

/** Whether content scoring is on, so the UI can say when it's off. */
export async function GET() {
  return NextResponse.json({ enabled: isContentScoringEnabled() }, { headers: NO_STORE });
}

/**
 * Transcribe one take's audio for content scoring (multipart field `audio`).
 *
 * The audio is held in memory for the single OpenAI request, then dropped:
 * it is never written to storage, and neither it nor the transcript is
 * logged. The browser passes the returned transcript on to the scoring route.
 */
export async function POST(request: Request) {
  if (!isContentScoringEnabled()) {
    return NextResponse.json(
      { error: "Content scoring is off", enabled: false },
      { status: 404, headers: NO_STORE },
    );
  }

  // Only this app's pages may spend its OpenAI key.
  const origin = request.headers.get("origin");
  if (!origin || !isAllowedOrigin(origin)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403, headers: NO_STORE });
  }

  // Refuse bodies of unknown length (chunked) too: formData() buffers the
  // whole body before the file size can be checked.
  const declared = Number(request.headers.get("content-length") ?? "NaN");
  if (!Number.isFinite(declared)) {
    return NextResponse.json({ error: "Content-Length required" }, { status: 411, headers: NO_STORE });
  }
  if (declared > MAX_AUDIO_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "Audio too large" }, { status: 413, headers: NO_STORE });
  }

  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("audio");
  } catch {
    return NextResponse.json({ error: "Expected multipart form data" }, { status: 400, headers: NO_STORE });
  }
  if (!(file instanceof Blob) || file.size === 0) {
    return NextResponse.json({ error: "audio required" }, { status: 400, headers: NO_STORE });
  }
  if (file.size > MAX_AUDIO_BYTES) {
    return NextResponse.json({ error: "Audio too large" }, { status: 413, headers: NO_STORE });
  }
  const contentType = file.type || "audio/webm";
  if (!AUDIO_TYPE.test(contentType)) {
    return NextResponse.json({ error: "Unsupported audio type" }, { status: 415, headers: NO_STORE });
  }

  const transcript = await transcribePitchAudio({
    audioBytes: new Uint8Array(await file.arrayBuffer()),
    audioContentType: contentType,
  });
  return NextResponse.json({ transcript }, { headers: NO_STORE });
}
