import { NextRequest, NextResponse } from "next/server";

export function authenticate(request: NextRequest) {
  const apiKey = request.headers.get("x-api-key");

  const expectedApiKey = process.env.API_KEY;

  if (!expectedApiKey) {
    return NextResponse.json(
      {
        success: false,
        message: "Server authentication is not configured",
      },
      { status: 500 }
    );
  }

  if (!apiKey || apiKey !== expectedApiKey) {
    return NextResponse.json(
      {
        success: false,
        message: "Unauthorized",
      },
      { status: 401 }
    );
  }

  return null;
}