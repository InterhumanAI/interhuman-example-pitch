"use client";

import type { ClientTokenPurpose } from "@/lib/interhuman/limits";

/**
 * Ask this app's server for a short-lived Interhuman client token. The API key
 * stays on the server; the token is scoped to one surface, locked to this
 * origin and capped to one pitch.
 */
export async function fetchClientToken(
  purpose: ClientTokenPurpose,
  clientRequestId: string,
  signal?: AbortSignal,
): Promise<string> {
  const res = await fetch("/api/interhuman/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ purpose, clientRequestId }),
    cache: "no-store",
    signal,
  });
  if (!res.ok) {
    let message = `Couldn't start the analysis (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      /* keep default */
    }
    throw new Error(message);
  }
  const body = (await res.json()) as { accessToken: string };
  return body.accessToken;
}
