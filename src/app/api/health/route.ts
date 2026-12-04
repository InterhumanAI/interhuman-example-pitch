import "server-only";

import { NextResponse } from "next/server";

import { allowedOrigins } from "@/lib/request-guards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    vercel: !!process.env.VERCEL,
    vercelEnv: process.env.VERCEL_ENV ?? null,
    hasInterhumanKey: !!process.env.INTERHUMAN_API_KEY,
    // Whether the token route knows any origin to mint client tokens for.
    hasAllowedOrigin: allowedOrigins().size > 0,
    // Whether rate limits are shared across instances (Upstash Redis).
    hasRateLimitStore: !!(
      (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) &&
      (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN)
    ),
    hasSupabaseUrl: !!process.env.NEXT_PUBLIC_SUPABASE_URL,
    hasSupabaseServiceRole: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
  });
}
