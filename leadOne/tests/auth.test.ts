import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authenticate } from "@/app/lib/auth";
import { API_KEY, makeRequest } from "./helpers";

describe("authenticate", () => {
  beforeEach(() => {
    vi.stubEnv("API_KEY", API_KEY);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns null when the key matches", () => {
    const req = makeRequest("http://localhost/api/leads", {
      headers: { "x-api-key": API_KEY },
    });
    expect(authenticate(req)).toBeNull();
  });

  it("returns 401 when the header is missing", async () => {
    const res = authenticate(makeRequest("http://localhost/api/leads"));
    expect(res?.status).toBe(401);
    expect(await res?.json()).toEqual({
      success: false,
      message: "Unauthorized",
    });
  });

  it("returns 401 when the key is wrong", () => {
    const req = makeRequest("http://localhost/api/leads", {
      headers: { "x-api-key": "wrong" },
    });
    expect(authenticate(req)?.status).toBe(401);
  });

  it("returns 500 when API_KEY is not configured", async () => {
    vi.stubEnv("API_KEY", "");
    const req = makeRequest("http://localhost/api/leads", {
      headers: { "x-api-key": "anything" },
    });
    const res = authenticate(req);
    expect(res?.status).toBe(500);
    expect(await res?.json()).toEqual({
      success: false,
       message: "Server authentication is not configured",
    });
  });

  it("does not accept an empty key even if API_KEY is empty", () => {
    vi.stubEnv("API_KEY", "");
    const req = makeRequest("http://localhost/api/leads", {
      headers: { "x-api-key": "" },
    });
    expect(authenticate(req)?.status).toBe(500);
  });
});
