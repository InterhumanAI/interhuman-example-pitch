import "server-only";

import { NextResponse } from "next/server";

import {
  ClientTokenError,
  mintClientToken,
  type ClientTokenPurpose,
} from "@/lib/interhuman/client-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * Mint a short-lived Interhuman client token for the browser.
 *
 * Body: `{ "purpose": "stream" | "upload", "clientRequestId"?: string }`.
 * - `stream`: `interhumanai.stream`, for a live `WS /v2/stream/analyze` session.
 * - `upload`: `interhumanai.upload`, for a `POST /v2/upload/analyze` job and
 *   its status polls.
 *
 * Either token is locked to the requesting origin (which must be this app's)
 * and capped to one pitch's worth of video. The API key never leaves the
 * server.
 */
export async function POST(request: Request) {
  let body: { purpose?: string; clientRequestId?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const purpose = body.purpose;
  if (purpose !== "stream" && purpose !== "upload") {
    return NextResponse.json(
      { error: 'purpose must be "stream" or "upload"' },
      { status: 400 },
    );
  }

  try {
    const token = await mintClientToken({
      purpose: purpose as ClientTokenPurpose,
      origin: request.headers.get("origin"),
      // Printable ASCII only: it travels as an HTTP header. Drop anything else.
      clientRequestId:
        typeof body.clientRequestId === "string" &&
        /^[\x20-\x7e]{1,256}$/.test(body.clientRequestId)
          ? body.clientRequestId
          : undefined,
    });
    return NextResponse.json(token, {
      headers: { "cache-control": "no-store" },
    });
  } catch (err) {
    if (err instanceof ClientTokenError) {
      const headers: Record<string, string> = { "cache-control": "no-store" };
      if (err.retryAfterSeconds) headers["retry-after"] = String(err.retryAfterSeconds);
      return NextResponse.json(
        { error: err.message, code: err.code ?? null },
        { status: err.status, headers },
      );
    }
    console.error("[/api/interhuman/token] failed", err);
    return NextResponse.json({ error: "Failed to mint token" }, { status: 500 });
  }
}
