import { NextRequest, NextResponse } from "next/server";

/** Consistent error envelope: { success: false, message, ...extra } */
export function errorResponse(
  status: number,
  message: string,
  extra: Record<string, unknown> = {},
) {
  return NextResponse.json({ success: false, message, ...extra }, { status });
}

export const serverError = () => errorResponse(500, "Internal server error");

/** Parse the JSON body without throwing, so bad JSON becomes a 400 (not a 500). */
export async function readJson(
  request: NextRequest,
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    return { ok: true, data: await request.json() };
  } catch {
    return { ok: false };
  }
}
