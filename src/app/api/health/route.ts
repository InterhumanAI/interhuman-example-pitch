import "server-only";

import { NextResponse } from "next/server";

import { allowedOrigins } from "@/lib/interhuman/client-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    vercel: !!process.env.VERCEL,
    vercelEnv: process.env.VERCEL_ENV ?? null,
    hasInterhumanKey: !!process.env.INTERHUMAN_API_KEY,
    // Origins the token route will mint client tokens for.
    allowedOrigins: Array.from(allowedOrigins()),
    hasSupabaseUrl: !!process.env.NEXT_PUBLIC_SUPABASE_URL,
    hasSupabaseServiceRole: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
  });
}
