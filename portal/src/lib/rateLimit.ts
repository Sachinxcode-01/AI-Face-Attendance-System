import type { NextRequest } from "next/server";

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

/**
 * Simple in-memory fixed-window rate limiter for Next.js Route Handlers.
 * shortcut: in-memory map resets per serverless cold start; swap for Upstash/Redis if multi-region strictness is required.
 */
export function checkRateLimit(
  req: NextRequest,
  keyPrefix: string,
  limit = 5,
  windowMs = 5 * 60 * 1000,
): { allowed: boolean; retryAfterSec: number } {
  const forwarded = req.headers.get("x-forwarded-for") || "";
  const ip = forwarded.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
  const key = `${keyPrefix}:${ip}`;
  const now = Date.now();

  if (buckets.size > 1000) {
    for (const [k, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(k);
    }
  }

  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (current.count >= limit) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }

  current.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

/**
 * Resolves remote backend base URL, ignoring localhost fallbacks in production builds.
 */
export function resolveRemoteApiBaseUrl(): string | null {
  const raw = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "").trim();
  if (!raw) return null;
  if (
    process.env.NODE_ENV === "production" &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(raw)
  ) {
    return null;
  }
  return raw.replace(/\/+$/, "");
}
