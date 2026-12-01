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

export const LEAD_ID = "3f2b8c1e-9a4d-4e6b-8f10-2c7d5a9b1e44";

const env = process.env as Record<string, string | undefined>;

/** Set env vars for the current test file's tests and restore them afterwards. */
export function useEnv(vars: Record<string, string | undefined>) {
  let saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    saved = {};
    for (const [key, value] of Object.entries(vars)) {
      saved[key] = env[key];
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
    jest.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  });
}

export function setEnv(key: string, value: string | undefined) {
  if (value === undefined) delete env[key];
  else env[key] = value;
}
