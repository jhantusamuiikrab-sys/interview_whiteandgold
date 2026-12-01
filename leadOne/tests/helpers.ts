import { NextRequest } from "next/server";

export const API_KEY = "test-key";

export function makeRequest(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: unknown } = {},
) {
  const { body, headers, method } = init;
  return new NextRequest(url, {
    method: method ?? "GET",
    headers,
    body:
      body === undefined
        ? undefined
        : typeof body === "string"
          ? body
          : JSON.stringify(body),
  });
}

export const authed = (extra: Record<string, string> = {}) => ({
  "x-api-key": API_KEY,
  ...extra,
});

export const idContext = (id: string) => ({ params: Promise.resolve({ id }) });
