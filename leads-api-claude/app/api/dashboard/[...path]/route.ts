import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/http";

// The dashboard UI calls this proxy, which attaches the server-side API key.
// That means anyone who can reach this route bypasses API-key auth, so it is
// only on outside production unless DASHBOARD_ENABLED=true is set explicitly.
const dashboardEnabled = () =>
  process.env.NODE_ENV !== "production" ||
  process.env.DASHBOARD_ENABLED === "true";

// Only /api/leads[/:id] may be proxied, and only plain path segments.
const SAFE_SEGMENT = /^[A-Za-z0-9-]+$/;

async function proxyRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  if (!dashboardEnabled()) {
    return errorResponse(404, "Not found");
  }

  try {
    const apiKey = process.env.API_KEY;

    if (!apiKey) {
      return errorResponse(500, "Server configuration error");
    }

    const { path } = await context.params;

    if (path[0] !== "leads" || path.length > 2 || !path.every((s) => SAFE_SEGMENT.test(s))) {
      return errorResponse(404, "Not found");
    }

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

    return new Response(responseBody, {
      status: response.status,
      headers: {
        "content-type":
          response.headers.get("content-type") ?? "application/json",
      },
    });
  } catch (error) {
    console.error("Dashboard proxy error:", error);

    return errorResponse(502, "Unable to connect to Leads API");
  }
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;