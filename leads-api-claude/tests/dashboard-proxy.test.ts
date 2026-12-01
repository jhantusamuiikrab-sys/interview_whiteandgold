import { DELETE, GET, PATCH, POST } from "@/app/api/dashboard/[...path]/route";
import { API_KEY, makeRequest, setEnv, useEnv } from "./helpers";

const pathContext = (...path: string[]) => ({ params: Promise.resolve({ path }) });

const upstream = (body: unknown, status = 200, contentType?: string) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: contentType ? { "content-type": contentType } : undefined,
  });

const originalNodeEnv = process.env.NODE_ENV;
let fetchMock: jest.SpyInstance;

useEnv({ API_KEY, DASHBOARD_ENABLED: undefined });

beforeEach(() => {
  fetchMock = jest.spyOn(globalThis, "fetch");
});

afterEach(() => {
  setEnv("NODE_ENV", originalNodeEnv);
});

describe("/api/dashboard/[...path] proxy", () => {
  it("forwards GET to /api/<path> with the query string and the server API key", async () => {
    fetchMock.mockResolvedValue(upstream({ success: true }, 200, "application/json"));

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

  it("forwards a lead id path", async () => {
    fetchMock.mockResolvedValue(upstream({ success: true }));
    const id = "3f2b8c1e-9a4d-4e6b-8f10-2c7d5a9b1e44";

    await GET(makeRequest(`http://localhost:3000/api/dashboard/leads/${id}`), pathContext("leads", id));

    expect(String(fetchMock.mock.calls[0][0])).toBe(`http://localhost:3000/api/leads/${id}`);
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
    fetchMock.mockImplementation(async () => upstream({ success: true }));

    await PATCH(
      makeRequest("http://localhost:3000/api/dashboard/leads/1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: { status: "contacted" },
      }),
      pathContext("leads", "1"),
    );
    await DELETE(
      makeRequest("http://localhost:3000/api/dashboard/leads/1", { method: "DELETE" }),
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

  describe("path restrictions", () => {
    it.each([
      [["health"]],
      [["dashboard", "leads"]],
      [["leads", "..", "health"]],
      [["leads", "%2e%2e"]],
      [["leads", "a/b"]],
      [["leads", "1", "extra"]],
    ])("returns 404 and does not call upstream for %j", async (path) => {
      const res = await GET(
        makeRequest("http://localhost:3000/api/dashboard/x"),
        pathContext(...path),
      );
      expect(res.status).toBe(404);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("production gate", () => {
    it("is disabled (404) in production unless DASHBOARD_ENABLED=true", async () => {
      setEnv("NODE_ENV", "production");

      const res = await GET(
        makeRequest("http://localhost:3000/api/dashboard/leads"),
        pathContext("leads"),
      );

      expect(res.status).toBe(404);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("works in production when DASHBOARD_ENABLED=true", async () => {
      setEnv("NODE_ENV", "production");
      setEnv("DASHBOARD_ENABLED", "true");
      fetchMock.mockResolvedValue(upstream({ success: true }));

      const res = await GET(
        makeRequest("http://localhost:3000/api/dashboard/leads"),
        pathContext("leads"),
      );

      expect(res.status).toBe(200);
    });
  });

  it("returns 500 without calling upstream when API_KEY is not configured", async () => {
    setEnv("API_KEY", "");

    const res = await GET(
      makeRequest("http://localhost:3000/api/dashboard/leads"),
      pathContext("leads"),
    );

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, message: "Server configuration error" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 502 when the upstream request fails", async () => {
    fetchMock.mockRejectedValue(new Error("ECONNREFUSED"));

    const res = await GET(
      makeRequest("http://localhost:3000/api/dashboard/leads"),
      pathContext("leads"),
    );

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      success: false,
      message: "Unable to connect to Leads API",
    });
  });
});
