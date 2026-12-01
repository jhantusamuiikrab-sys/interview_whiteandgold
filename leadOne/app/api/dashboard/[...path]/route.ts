import { NextRequest, NextResponse } from "next/server";

async function proxyRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  try {
    const apiKey = process.env.API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        { success: false, message: "API key is not configured" },
        { status: 500 },
      );
    }

    const { path } = await context.params;

    // Forward /api/dashboard/leads/123
    // to /api/leads/123
    const targetUrl = new URL(
      `/api/${path.join("/")}${request.nextUrl.search}`,
      request.nextUrl.origin,
    );

    const headers = new Headers({
      "x-api-key": apiKey,
    });

    const contentType = request.headers.get("content-type");

    if (contentType) {
      headers.set("content-type", contentType);
    }

    const options: RequestInit = {
      method: request.method,
      headers,
      cache: "no-store",
    };

    if (request.method !== "GET" && request.method !== "HEAD") {
      options.body = await request.text();
    }

    const response = await fetch(targetUrl, options);
    const responseBody = await response.text();

    return new NextResponse(responseBody, {
      status: response.status,
      headers: {
        "content-type":
          response.headers.get("content-type") ?? "application/json",
      },
    });
  } catch (error) {
    console.error("Dashboard proxy error:", error);

    return NextResponse.json(
      { success: false, message: "Unable to connect to Leads API" },
      { status: 500 },
    );
  }
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;