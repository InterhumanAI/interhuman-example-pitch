import "server-only";

import {
  AuthClient,
  InterhumanApiError,
  InterhumanConfigError,
  Scope,
  type ScopeValue,
} from "@interhumanai/sdk";

import { getInterhumanApiKey } from "@/lib/interhuman";
import { MAX_PITCH_SECONDS } from "@/lib/interhuman/limits";

/**
 * Mints short-lived Interhuman client tokens for the browser
 * (`POST /v1/client_tokens`). The API key stays on the server: the browser only
 * ever sees a token that is scoped to one surface, locked to this app's
 * origin, and capped to the video of one pitch.
 */

/** Extra video seconds on top of one pitch, for recorder stop latency. */
const VIDEO_BUDGET_SLACK_SECONDS = 20;

export type { ClientTokenPurpose } from "@/lib/interhuman/limits";
import type { ClientTokenPurpose } from "@/lib/interhuman/limits";

interface TokenPolicy {
  scopes: ScopeValue[];
  /** Token lifetime in seconds (the API clamps it to 60–3600). */
  expiresIn: number;
  maxDurationSeconds?: number;
  maxConcurrent?: number;
}

const POLICIES: Record<ClientTokenPurpose, TokenPolicy> = {
  // One live session: the pitch itself plus the graceful-close drain, and
  // enough left over to reconnect once if the socket drops.
  stream: {
    scopes: [Scope.Stream],
    expiresIn: 300,
    maxDurationSeconds: MAX_PITCH_SECONDS + 120,
    maxConcurrent: 1,
  },
  // One upload job: the token must outlive the submit (with its retries) and
  // every status poll until the job is done. See UPLOAD_POLL_TIMEOUT_MS.
  upload: {
    scopes: [Scope.Upload],
    expiresIn: 900,
  },
};

export interface MintedClientToken {
  accessToken: string;
  /** ISO timestamp the token stops working. */
  expiresAt: string;
}

export class ClientTokenError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ClientTokenError";
  }
}

function originOf(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withScheme).origin;
  } catch {
    return null;
  }
}

/**
 * The browser origins allowed to use this app's client tokens:
 * `NEXT_PUBLIC_APP_URL` and the URLs Vercel gives the deployment. Under
 * `next dev`, localhost on any port is allowed too (see isAllowedOrigin).
 */
export function allowedOrigins(): Set<string> {
  const origins = new Set<string>();
  for (const candidate of [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_URL,
  ]) {
    const origin = originOf(candidate);
    if (origin) origins.add(origin);
  }
  return origins;
}

/** Under `next dev`, any localhost port is this app. */
function isLocalDevOrigin(origin: string): boolean {
  if (process.env.NODE_ENV !== "development") return false;
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === "http:" && (hostname === "localhost" || hostname === "127.0.0.1");
  } catch {
    return false;
  }
}

export function isAllowedOrigin(origin: string): boolean {
  return allowedOrigins().has(origin) || isLocalDevOrigin(origin);
}

/**
 * Mint a client token for `purpose`, usable only from `origin`. Throws
 * ClientTokenError with the HTTP status the route should answer with.
 */
export async function mintClientToken(args: {
  purpose: ClientTokenPurpose;
  origin: string | null;
  clientRequestId?: string;
}): Promise<MintedClientToken> {
  const { purpose, origin, clientRequestId } = args;

  if (!origin || !isAllowedOrigin(origin)) {
    throw new ClientTokenError(
      "This origin may not request analysis tokens. Set NEXT_PUBLIC_APP_URL to the app's URL.",
      403,
    );
  }

  const policy = POLICIES[purpose];
  const auth = new AuthClient();
  try {
    const token = await auth.createClientToken({
      apiKey: getInterhumanApiKey(),
      scopes: policy.scopes,
      expiresIn: policy.expiresIn,
      maxDurationSeconds: policy.maxDurationSeconds,
      maxConcurrent: policy.maxConcurrent,
      maxVideoSeconds: MAX_PITCH_SECONDS + VIDEO_BUDGET_SLACK_SECONDS,
      allowedOrigins: [origin],
      clientRequestId,
    });
    return {
      accessToken: token.access_token,
      expiresAt: new Date(Date.now() + token.expires_in * 1000).toISOString(),
    };
  } catch (err) {
    throw toClientTokenError(err);
  }
}

function toClientTokenError(err: unknown): ClientTokenError {
  if (err instanceof ClientTokenError) return err;
  if (err instanceof InterhumanConfigError) {
    return new ClientTokenError(err.message, 400);
  }
  if (err instanceof InterhumanApiError) {
    const code = err.errorId;
    console.error("[client-token] mint failed", {
      status: err.status,
      code,
      correlationId: err.correlationId,
      clientRequestId: err.clientRequestId,
    });
    switch (code) {
      case "ih2001":
      case "ih2002":
      case "ih2011":
        return new ClientTokenError(
          "The server's INTERHUMAN_API_KEY was rejected. Check the key.",
          500,
          code,
        );
      case "ih2009":
        return new ClientTokenError(
          "The server's INTERHUMAN_API_KEY lacks the scope this analysis needs.",
          500,
          code,
        );
      case "ih3001":
      case "ih3002":
        return new ClientTokenError(
          "Too many analyses are starting right now. Try again in a moment.",
          429,
          code,
          err.retryAfterSeconds,
        );
      case "ih3003":
      case "ih3004":
      case "ih3005":
        return new ClientTokenError(
          "The analysis quota for this demo is used up. Try again later.",
          503,
          code,
        );
      default:
        return new ClientTokenError(
          "Couldn't start the analysis. Try again in a moment.",
          err.status >= 500 ? 503 : 502,
          code,
          err.retryAfterSeconds,
        );
    }
  }
  if (err instanceof Error && err.name === "InterhumanAPIError") {
    // getInterhumanApiKey(): INTERHUMAN_API_KEY is not set.
    return new ClientTokenError(err.message, 500);
  }
  console.error("[client-token] mint failed", err);
  return new ClientTokenError("Couldn't start the analysis.", 502);
}
