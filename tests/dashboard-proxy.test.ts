import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PATCH, POST } from "@/app/api/dashboard/[...path]/route";
import { API_KEY, makeRequest } from "./helpers";

const fetchMock = vi.fn();
const pathContext = (...path: string[]) => ({ params: Promise.resolve({ path }) });

const upstream = (body: unknown, status = 200, contentType?: string) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: contentType ? { "content-type": contentType } : undefined,
  });

beforeEach(() => {
  vi.stubEnv("API_KEY", API_KEY);
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("/api/dashboard/[...path] proxy", () => {
  it("forwards GET to /api/<path> with the query string and server API key", async () => {
    fetchMock.mockResolvedValue(
      upstream({ success: true }, 200, "application/json"),
    );

    const res = await GET(
      makeRequest("http://localhost:3000/api/dashboard/leads?status=new&page=2"),
      pathContext("leads"),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });

    const [target, options] = fetchMock.mock.calls[0];
    expect(String(target)).toBe("http://localhost:3000/api/leads?status=new&page=2");
    expect(options.method).toBe("GET");
    expect(options.cache).toBe("no-store");
    expect(options.body).toBeUndefined();
    expect(options.headers.get("x-api-key")).toBe(API_KEY);
  });

  it("forwards nested paths (e.g. leads/123)", async () => {
    fetchMock.mockResolvedValue(upstream({ success: true }));

    await GET(
      makeRequest("http://localhost:3000/api/dashboard/leads/123"),
      pathContext("leads", "123"),
    );

    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "http://localhost:3000/api/leads/123",
    );
  });

  it("forwards POST body and content-type", async () => {
    fetchMock.mockResolvedValue(upstream({ success: true }, 201));
    const payload = { name: "Jane Doe", phone: "4165550123", source: "website" };

    const res = await POST(
      makeRequest("http://localhost:3000/api/dashboard/leads", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload,
      }),
      pathContext("leads"),
    );

    expect(res.status).toBe(201);
    const [, options] = fetchMock.mock.calls[0];
    expect(options.method).toBe("POST");
    expect(options.body).toBe(JSON.stringify(payload));
    expect(options.headers.get("content-type")).toBe("application/json");
  });

  it("forwards PATCH and DELETE with the correct method", async () => {
    fetchMock.mockResolvedValue(upstream({ success: true }));

    await PATCH(
      makeRequest("http://localhost:3000/api/dashboard/leads/1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: { status: "contacted" },
      }),
      pathContext("leads", "1"),
    );
    await DELETE(
      makeRequest("http://localhost:3000/api/dashboard/leads/1", {
        method: "DELETE",
      }),
      pathContext("leads", "1"),
    );

    expect(fetchMock.mock.calls[0][1].method).toBe("PATCH");
    expect(fetchMock.mock.calls[0][1].body).toBe('{"status":"contacted"}');
    expect(fetchMock.mock.calls[1][1].method).toBe("DELETE");
  });

  it("ignores any x-api-key sent by the browser and uses the server key", async () => {
    fetchMock.mockResolvedValue(upstream({ success: true }));

    await GET(
      makeRequest("http://localhost:3000/api/dashboard/leads", {
        headers: { "x-api-key": "attacker-key" },
      }),
      pathContext("leads"),
    );

    expect(fetchMock.mock.calls[0][1].headers.get("x-api-key")).toBe(API_KEY);
  });

  it("passes through upstream status and body unchanged", async () => {
    fetchMock.mockResolvedValue(
      upstream({ success: false, message: "Lead not found" }, 404, "application/json"),
    );

    const res = await GET(
      makeRequest("http://localhost:3000/api/dashboard/leads/999"),
      pathContext("leads", "999"),
    );

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, message: "Lead not found" });
  });

  it("returns 500 without calling upstream when API_KEY is not configured", async () => {
    vi.stubEnv("API_KEY", "");

    const res = await GET(
      makeRequest("http://localhost:3000/api/dashboard/leads"),
      pathContext("leads"),
    );

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      success: false,
      message: "API key is not configured",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 500 when the upstream request fails", async () => {
    fetchMock.mockRejectedValue(new Error("ECONNREFUSED"));

    const res = await GET(
      makeRequest("http://localhost:3000/api/dashboard/leads"),
      pathContext("leads"),
    );

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      success: false,
      message: "Unable to connect to Leads API",
    });
  });
});
