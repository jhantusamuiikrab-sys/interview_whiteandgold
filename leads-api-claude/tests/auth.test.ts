import { authenticate } from "@/lib/auth";
import { API_KEY, makeRequest, setEnv, useEnv } from "./helpers";

const req = (headers?: Record<string, string>) =>
  makeRequest("http://localhost/api/leads", { headers });

describe("authenticate", () => {
  useEnv({ API_KEY });

  it("returns null when the key matches", () => {
    expect(authenticate(req({ "x-api-key": API_KEY }))).toBeNull();
  });

  it("returns 401 when the header is missing", async () => {
    const res = authenticate(req());
    expect(res?.status).toBe(401);
    expect(await res?.json()).toEqual({ success: false, message: "Unauthorized" });
  });

  it("returns 401 when the key is wrong", () => {
    expect(authenticate(req({ "x-api-key": "wrong" }))?.status).toBe(401);
  });

  it("returns 401 for a key that only differs in length / prefix", () => {
    expect(authenticate(req({ "x-api-key": API_KEY + "x" }))?.status).toBe(401);
    expect(authenticate(req({ "x-api-key": API_KEY.slice(0, -1) }))?.status).toBe(401);
  });

  it("returns 401 for an empty key", () => {
    expect(authenticate(req({ "x-api-key": "" }))?.status).toBe(401);
  });

  it("is case-sensitive", () => {
    expect(authenticate(req({ "x-api-key": API_KEY.toUpperCase() }))?.status).toBe(401);
  });

  it("returns 500 when API_KEY is not configured, never letting anything through", async () => {
    setEnv("API_KEY", undefined);
    const res = authenticate(req({ "x-api-key": "anything" }));
    expect(res?.status).toBe(500);
    expect(await res?.json()).toEqual({
      success: false,
      message: "Server configuration error",
    });
  });

  it("returns 500 (not a bypass) when API_KEY is empty and the caller sends an empty key", () => {
    setEnv("API_KEY", "");
    expect(authenticate(req({ "x-api-key": "" }))?.status).toBe(500);
  });
});
