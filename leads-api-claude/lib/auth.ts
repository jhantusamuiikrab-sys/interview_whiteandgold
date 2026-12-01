import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "./http";

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/**
 * Checks the x-api-key header. Returns a NextResponse to send back when the
 * request must be rejected, or null when it is allowed to continue.
 */
export function authenticate(request: NextRequest): NextResponse | null {
  const expected = process.env.API_KEY;

  if (!expected) {
    console.error("API_KEY environment variable is not set");
    return errorResponse(500, "Server configuration error");
  }

  const provided = request.headers.get("x-api-key");

  // Hash both sides so the comparison is constant-time and length-safe.
  if (!provided || !timingSafeEqual(sha256(provided), sha256(expected))) {
    return errorResponse(401, "Unauthorized");
  }

  return null;
}
