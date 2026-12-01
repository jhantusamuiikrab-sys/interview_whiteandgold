import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPool } = vi.hoisted(() => ({
  mockPool: { query: vi.fn(), connect: vi.fn() },
}));
vi.mock("@/app/lib/db", () => ({ default: mockPool }));

import { GET, POST } from "@/app/api/leads/route";
import { API_KEY, authed, makeRequest } from "./helpers";
type TestHeaders = Record<string, string>;
const URL_BASE = "http://localhost/api/leads";

beforeEach(() => {
  vi.stubEnv("API_KEY", API_KEY);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/leads", () => {
  const validBody = {
    name: "Jane Doe",
    phone: "(416) 555-0123",
    email: "jane@example.com",
    source: "website",
    budget: 450000,
    looking_for: "2 bed condo",
  };

  const post = (body: unknown, headers: TestHeaders = authed()) =>
    POST(makeRequest(URL_BASE, { method: "POST", headers, body }));

  it("requires authentication", async () => {
    const res = await post(validBody, {});
    expect(res.status).toBe(401);
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it("creates a lead and normalizes the phone number", async () => {
    const row = { id: "1", ...validBody, phone: "+14165550123" };
    mockPool.query.mockResolvedValue({ rows: [row] });

    const res = await post(validBody);

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      success: true,
      message: "Lead created successfully",
      data: row,
    });
    expect(mockPool.query).toHaveBeenCalledTimes(1);
    const [sql, params] = mockPool.query.mock.calls[0];
    expect(sql).toContain("INSERT INTO leads");
    expect(params).toEqual([
      "Jane Doe",
      "+14165550123",
      "jane@example.com",
      "website",
      450000,
      "2 bed condo",
    ]);
  });

  it("stores null for omitted optional fields and empty email", async () => {
    mockPool.query.mockResolvedValue({ rows: [{ id: "2" }] });

    await post({
      name: "John Smith",
      phone: "4165550123",
      email: "",
      source: "phone",
    });

    expect(mockPool.query.mock.calls[0][1]).toEqual([
      "John Smith",
      "+14165550123",
      null,
      "phone",
      null,
      null,
    ]);
  });

  it("keeps a budget of 0 instead of converting it to null", async () => {
    mockPool.query.mockResolvedValue({ rows: [{ id: "3" }] });

    await post({ ...validBody, budget: 0 });

    expect(mockPool.query.mock.calls[0][1][4]).toBe(0);
  });

  it("returns 400 with error details when validation fails", async () => {
    const res = await post({ name: "J", phone: "1", source: "tiktok" });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.success).toBe(false);
    expect(json.message).toBe("Validation failed");
    expect(json.errors).toBeDefined();
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it("returns 400 for a phone number that is not Canadian", async () => {
    // Passes the schema (10+ chars) but fails normalization
    const res = await post({ ...validBody, phone: "0165550123" });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      message: "Invalid Canadian phone number",
    });
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it("returns 409 on a duplicate phone number", async () => {
    mockPool.query.mockRejectedValue(
      Object.assign(new Error("duplicate key"), { code: "23505" }),
    );

    const res = await post(validBody);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      message: "A lead with this phone number already exists",
    });
  });

  it("returns 500 on unexpected database errors", async () => {
    mockPool.query.mockRejectedValue(new Error("boom"));

    const res = await post(validBody);

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      success: false,
      message: "Internal server error",
    });
  });

  // Currently a malformed body falls into the generic catch and returns 500.
  it.todo("returns 400 (not 500) when the request body is not valid JSON");
});

describe("GET /api/leads", () => {
  const get = (query = "", headers: TestHeaders = authed()) =>
    GET(makeRequest(`${URL_BASE}${query}`, { headers }));

  it("requires authentication", async () => {
    const res = await get("", {});
    expect(res.status).toBe(401);
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it("returns the first page with defaults (page 1, limit 10)", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [{ count: "25" }] })
      .mockResolvedValueOnce({ rows: [{ id: "1" }, { id: "2" }] });

    const res = await get();
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data).toEqual([{ id: "1" }, { id: "2" }]);
    expect(json.pagination).toEqual({
      page: 1,
      limit: 10,
      total: 25,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: false,
    });

    const [countSql, countParams] = mockPool.query.mock.calls[0];
    expect(countSql).toContain("SELECT COUNT(*) FROM leads");
    expect(countSql).not.toContain("WHERE");
    expect(countParams).toEqual([]);

    const [listSql, listParams] = mockPool.query.mock.calls[1];
    expect(listSql).toContain("ORDER BY created_at DESC");
    expect(listSql).toContain("LIMIT $1");
    expect(listSql).toContain("OFFSET $2");
    expect(listParams).toEqual([10, 0]);
  });

  it("computes offset and pagination flags for a middle page", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [{ count: "25" }] })
      .mockResolvedValueOnce({ rows: [] });

    const json = await (await get("?page=2&limit=10")).json();

    expect(mockPool.query.mock.calls[1][1]).toEqual([10, 10]);
    expect(json.pagination).toMatchObject({
      page: 2,
      hasNextPage: true,
      hasPreviousPage: true,
    });
  });

  it("reports no next page on the last page", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [{ count: "25" }] })
      .mockResolvedValueOnce({ rows: [] });

    const json = await (await get("?page=3&limit=10")).json();

    expect(json.pagination).toMatchObject({
      hasNextPage: false,
      hasPreviousPage: true,
      totalPages: 3,
    });
  });

  it("handles an empty result set", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [{ count: "0" }] })
      .mockResolvedValueOnce({ rows: [] });

    const json = await (await get()).json();

    expect(json.data).toEqual([]);
    expect(json.pagination).toMatchObject({
      total: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
    });
  });

  it("applies status and source filters with parameterized SQL", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [{ count: "1" }] })
      .mockResolvedValueOnce({ rows: [{ id: "1" }] });

    const res = await get("?status=new&source=website&limit=5");

    expect(res.status).toBe(200);
    const [countSql, countParams] = mockPool.query.mock.calls[0];
    expect(countSql).toContain("WHERE status = $1 AND source = $2");
    expect(countParams).toEqual(["new", "website"]);

    const [listSql, listParams] = mockPool.query.mock.calls[1];
    expect(listSql).toContain("LIMIT $3");
    expect(listSql).toContain("OFFSET $4");
    expect(listParams).toEqual(["new", "website", 5, 0]);
  });

  it("filters by status only", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [{ count: "0" }] })
      .mockResolvedValueOnce({ rows: [] });

    await get("?status=qualified");

    expect(mockPool.query.mock.calls[0][0]).toContain("WHERE status = $1");
    expect(mockPool.query.mock.calls[0][1]).toEqual(["qualified"]);
  });

  it.each([
    ["page=0"],
    ["page=-1"],
    ["page=1.5"],
    ["page=abc"],
    ["limit=0"],
    ["limit=101"],
    ["limit=abc"],
  ])("returns 400 for invalid pagination (%s)", async (query) => {
    const res = await get(`?${query}`);

    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe(
      "Page must be positive and limit must be between 1 and 100",
    );
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it("accepts the maximum limit of 100", async () => {
    mockPool.query
      .mockResolvedValueOnce({ rows: [{ count: "0" }] })
      .mockResolvedValueOnce({ rows: [] });

    expect((await get("?limit=100")).status).toBe(200);
  });

  it("returns 400 for an unknown status filter", async () => {
    const res = await get("?status=bogus");

    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe("Invalid status filter");
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it("returns 400 for an unknown source filter", async () => {
    const res = await get("?source=bogus");

    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe("Invalid source filter");
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it("does not interpolate filter values into the SQL", async () => {
    // SQL-injection attempt is rejected by the allow-list before reaching the DB
    const res = await get("?status=new'%20OR%201=1--");

    expect(res.status).toBe(400);
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it("returns 500 when the database fails", async () => {
    mockPool.query.mockRejectedValue(new Error("boom"));

    const res = await get();

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      success: false,
      message: "Internal server error",
    });
  });
});
