import "server-only";

import { NextResponse } from "next/server";

import { rateLimitResponse } from "@/lib/rate-limit";
import { isAllowedOrigin, readTranscribeRequest } from "@/lib/request-guards";
import {
  isContentScoringEnabled,
  transcribePitchAudio,
} from "@/lib/transcribe-pitch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "cache-control": "no-store" };

/** Whether content scoring is on, so the UI can say when it's off. */
export async function GET() {
  return NextResponse.json({ enabled: isContentScoringEnabled() }, { headers: NO_STORE });
}

/**
 * Transcribe one take's audio for content scoring (multipart field `audio`,
 * at most MAX_AUDIO_BYTES, 1.5 MB).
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

  // The origin check only stops other websites' pages from calling this
  // route; a script can forge Origin. The rate limits bound what any one
  // client, and all clients together, can spend on the OpenAI key.
  // Order: other origins are refused without being counted (so other sites
  // can't use up the global limit), then the limit is counted before the body
  // is read (so refused callers cost no buffering).
  if (!isAllowedOrigin(request.headers.get("origin"))) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403, headers: NO_STORE });
  }
  const limited = await rateLimitResponse("transcribe", request);
  if (limited) return limited;
  const checked = await readTranscribeRequest(request);
  if (!checked.ok) {
    return NextResponse.json({ error: checked.error }, { status: checked.status, headers: NO_STORE });
  }

  const transcript = await transcribePitchAudio({
    audioBytes: new Uint8Array(await checked.audio.arrayBuffer()),
    audioContentType: checked.contentType,
  });
  return NextResponse.json({ transcript }, { headers: NO_STORE });
}
