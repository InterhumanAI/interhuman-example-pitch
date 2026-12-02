import "server-only";

import {
  AuthClient,
  InterhumanApiError,
  InterhumanConfigError,
} from "@interhumanai/sdk";

import { getInterhumanApiKey } from "@/lib/interhuman";
import { CLIENT_TOKEN_POLICIES } from "@/lib/interhuman/limits";
import { isAllowedOrigin } from "@/lib/request-guards";

/**
 * Mints short-lived Interhuman client tokens for the browser
 * (`POST /v2/client_tokens`). The API key stays on the server: the browser only
 * ever sees a token that is scoped to one surface, locked to this app's
 * origin, and capped to the video of one pitch (CLIENT_TOKEN_POLICIES).
 *
 * The origin lock stops other websites from using a token from their
 * visitors' browsers. It doesn't stop a script that forges `Origin`; the
 * token route's rate limits (src/lib/rate-limit.ts) bound that.
 */

export type { ClientTokenPurpose } from "@/lib/interhuman/limits";
import type { ClientTokenPurpose } from "@/lib/interhuman/limits";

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

  const policy = CLIENT_TOKEN_POLICIES[purpose];
  const auth = new AuthClient();
  try {
    const token = await auth.createClientToken({
      apiKey: getInterhumanApiKey(),
      scopes: [policy.scope],
      expiresIn: policy.expiresIn,
      maxDurationSeconds: policy.maxDurationSeconds,
      maxConcurrent: policy.maxConcurrent,
      maxVideoSeconds: policy.maxVideoSeconds,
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
