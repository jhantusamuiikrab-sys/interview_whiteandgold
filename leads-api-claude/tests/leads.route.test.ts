import pool from "@/lib/db";
import { GET, POST } from "@/app/api/leads/route";
import { API_KEY, authed, makeRequest, useEnv } from "./helpers";

jest.mock("@/lib/db", () => ({
  __esModule: true,
  default: { query: jest.fn(), connect: jest.fn() },
}));
const mockPool = jest.mocked(pool);
const query = mockPool.query as unknown as jest.Mock;

const URL_BASE = "http://localhost/api/leads";

useEnv({ API_KEY });

describe("POST /api/leads", () => {
  const validBody = {
    name: "Jane Doe",
    phone: "(416) 555-0123",
    email: "jane@example.com",
    source: "website",
    budget: 450000,
    looking_for: "2 bed condo",
  };

  const post = (body: unknown, headers: Record<string, string> = authed()) =>
    POST(makeRequest(URL_BASE, { method: "POST", headers, body }));

  describe("authentication", () => {
    it("returns 401 without an API key and never touches the DB", async () => {
      const res = await post(validBody, {});
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ success: false, message: "Unauthorized" });
      expect(query).not.toHaveBeenCalled();
    });

    it("returns 401 with a wrong API key", async () => {
      const res = await post(validBody, { "x-api-key": "nope" });
      expect(res.status).toBe(401);
      expect(query).not.toHaveBeenCalled();
    });
  });

  describe("success", () => {
    it("creates a lead and normalizes the phone number", async () => {
      const row = { id: "1", ...validBody, phone: "+14165550123", status: "new" };
      query.mockResolvedValue({ rows: [row] });

      const res = await post(validBody);

      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({
        success: true,
        message: "Lead created successfully",
        data: row,
      });
      expect(query).toHaveBeenCalledTimes(1);
      const [sql, params] = query.mock.calls[0];
      expect(sql).toContain("INSERT INTO leads");
      expect(sql).toContain("ON CONFLICT (phone) DO NOTHING");
      expect(params).toEqual([
        "Jane Doe",
        "+14165550123",
        "jane@example.com",
        "website",
        450000,
        "2 bed condo",
      ]);
    });

    it("stores null for omitted optional fields and an empty email", async () => {
      query.mockResolvedValue({ rows: [{ id: "2" }] });

      await post({ name: "John Smith", phone: "4165550123", email: "", source: "phone" });

      expect(query.mock.calls[0][1]).toEqual([
        "John Smith",
        "+14165550123",
        null,
        "phone",
        null,
        null,
      ]);
    });

    it("stores null when optional fields are sent as null", async () => {
      query.mockResolvedValue({ rows: [{ id: "2" }] });

      await post({ ...validBody, email: null, budget: null, looking_for: null });

      expect(query.mock.calls[0][1].slice(2)).toEqual([null, "website", null, null]);
    });

    it("keeps a budget of 0 instead of converting it to null", async () => {
      query.mockResolvedValue({ rows: [{ id: "3" }] });
      await post({ ...validBody, budget: 0 });
      expect(query.mock.calls[0][1][4]).toBe(0);
    });

    it("lowercases the email", async () => {
      query.mockResolvedValue({ rows: [{ id: "4" }] });
      await post({ ...validBody, email: "Jane@Example.COM" });
      expect(query.mock.calls[0][1][2]).toBe("jane@example.com");
    });

    it.each(["416-555-0123", "+1 416 555 0123", "1.416.555.0123", "14165550123"])(
      "accepts the phone format %s",
      async (phone) => {
        query.mockResolvedValue({ rows: [{ id: "5" }] });
        const res = await post({ ...validBody, phone });
        expect(res.status).toBe(201);
        expect(query.mock.calls[0][1][1]).toBe("+14165550123");
      },
    );

    it("ignores a client-supplied status / id / timestamps", async () => {
      query.mockResolvedValue({ rows: [{ id: "6" }] });

      await post({ ...validBody, status: "closed_won", id: "x", created_at: "2000-01-01" });

      const [sql, params] = query.mock.calls[0];
      expect(params).toHaveLength(6);
      expect(params).not.toContain("closed_won");
      expect(sql).not.toMatch(/\bstatus\b/);
    });
  });

  describe("validation errors (400)", () => {
    it("returns field-level errors and does not hit the DB", async () => {
      const res = await post({ name: "", phone: "1", source: "tiktok", email: "bad" });
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.success).toBe(false);
      expect(json.message).toBe("Validation failed");
      expect(Object.keys(json.errors.fieldErrors)).toEqual(
        expect.arrayContaining(["name", "source", "email"]),
      );
      expect(query).not.toHaveBeenCalled();
    });

    it("returns 400 for a phone number that is not Canadian", async () => {
      const res = await post({ ...validBody, phone: "0165550123" });
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.message).toBe("Validation failed");
      expect(json.errors.fieldErrors.phone).toEqual(["Invalid Canadian phone number"]);
      expect(query).not.toHaveBeenCalled();
    });

    it.each([
      ["missing name", { ...validBody, name: undefined }],
      ["missing source", { ...validBody, source: undefined }],
      ["missing phone", { ...validBody, phone: undefined }],
      ["negative budget", { ...validBody, budget: -5 }],
      ["budget as a string", { ...validBody, budget: "lots" }],
      ["empty object", {}],
      ["JSON null", null],
      ["JSON array", []],
    ])("returns 400 for %s", async (_label, body) => {
      const res = await post(body === null ? "null" : body);
      expect(res.status).toBe(400);
      expect(query).not.toHaveBeenCalled();
    });

    it("returns 400 (not 500) when the body is not valid JSON", async () => {
      const res = await post("{not json");
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        success: false,
        message: "Request body must be valid JSON",
      });
    });

    it("returns 400 for an empty body", async () => {
      const res = await POST(makeRequest(URL_BASE, { method: "POST", headers: authed() }));
      expect(res.status).toBe(400);
    });
  });

  describe("duplicates", () => {
    it("returns 409 with the existing lead id when the phone already exists", async () => {
      query
        .mockResolvedValueOnce({ rows: [] }) // ON CONFLICT DO NOTHING -> no row
        .mockResolvedValueOnce({ rows: [{ id: "existing-id" }] });

      const res = await post(validBody);

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({
        success: false,
        message: "A lead with this phone number already exists",
        existing_lead_id: "existing-id",
      });
      expect(query.mock.calls[1][1]).toEqual(["+14165550123"]);
    });

    it("detects duplicates across phone formats (lookup uses the normalized number)", async () => {
      query.mockResolvedValue({ rows: [] });
      await post({ ...validBody, phone: "1-416-555-0123" });
      await post({ ...validBody, phone: "416.555.0123" });
      const insertPhones = query.mock.calls.filter((c) => /INSERT/.test(c[0])).map((c) => c[1][1]);
      expect(insertPhones).toEqual(["+14165550123", "+14165550123"]);
    });

    it("still returns 409 if the existing row vanished between the two queries", async () => {
      query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
      const res = await post(validBody);
      expect(res.status).toBe(409);
      expect((await res.json()).existing_lead_id).toBeNull();
    });
  });

  describe("server errors", () => {
    it("returns 500 on unexpected database errors without leaking details", async () => {
      query.mockRejectedValue(new Error("connection string postgres://secret"));

      const res = await post(validBody);
      const text = await res.text();

      expect(res.status).toBe(500);
      expect(JSON.parse(text)).toEqual({ success: false, message: "Internal server error" });
      expect(text).not.toContain("secret");
    });
  });
});

describe("GET /api/leads", () => {
  const get = (queryString = "", headers: Record<string, string> = authed()) =>
    GET(makeRequest(`${URL_BASE}${queryString}`, { headers }));

  const mockCountAndRows = (count: number, rows: unknown[] = []) => {
    query
      .mockResolvedValueOnce({ rows: [{ count: String(count) }] })
      .mockResolvedValueOnce({ rows });
  };

  it("returns 401 without a valid API key", async () => {
    expect((await get("", {})).status).toBe(401);
    expect((await get("", { "x-api-key": "bad" })).status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });

  it("returns the first page with defaults (page 1, limit 10)", async () => {
    mockCountAndRows(25, [{ id: "1" }, { id: "2" }]);

    const res = await get();
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data).toEqual([{ id: "1" }, { id: "2" }]);
    expect(json.pagination).toEqual({
      page: 1,
      limit: 10,
      total: 25,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: false,
    });

    const [countSql, countParams] = query.mock.calls[0];
    expect(countSql).toContain("SELECT COUNT(*) FROM leads");
    expect(countSql).not.toContain("WHERE");
    expect(countParams).toEqual([]);

    const [listSql, listParams] = query.mock.calls[1];
    expect(listSql).toContain("ORDER BY created_at DESC, id DESC");
    expect(listSql).toContain("LIMIT $1");
    expect(listSql).toContain("OFFSET $2");
    expect(listParams).toEqual([10, 0]);
  });

  it("computes offset and flags for a middle page", async () => {
    mockCountAndRows(25);
    const json = await (await get("?page=2&limit=10")).json();

    expect(query.mock.calls[1][1]).toEqual([10, 10]);
    expect(json.pagination).toMatchObject({ page: 2, hasNextPage: true, hasPreviousPage: true });
  });

  it("reports no next page on the last page", async () => {
    mockCountAndRows(25);
    const json = await (await get("?page=3&limit=10")).json();

    expect(json.pagination).toMatchObject({
      hasNextPage: false,
      hasPreviousPage: true,
      totalPages: 3,
    });
  });

  it("reports no next page when the total is an exact multiple of the limit", async () => {
    mockCountAndRows(20);
    const json = await (await get("?page=2&limit=10")).json();
    expect(json.pagination).toMatchObject({ totalPages: 2, hasNextPage: false });
  });

  it("returns an empty list (not an error) when the page is past the end", async () => {
    mockCountAndRows(5);
    const res = await get("?page=99");
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data).toEqual([]);
    expect(json.pagination).toMatchObject({ total: 5, hasNextPage: false, hasPreviousPage: true });
  });

  it("handles an empty result set", async () => {
    mockCountAndRows(0);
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
    mockCountAndRows(1, [{ id: "1" }]);

    const res = await get("?status=new&source=website&limit=5");

    expect(res.status).toBe(200);
    const [countSql, countParams] = query.mock.calls[0];
    expect(countSql).toContain("WHERE status = $1 AND source = $2");
    expect(countParams).toEqual(["new", "website"]);

    const [listSql, listParams] = query.mock.calls[1];
    expect(listSql).toContain("LIMIT $3");
    expect(listSql).toContain("OFFSET $4");
    expect(listParams).toEqual(["new", "website", 5, 0]);
  });

  it("filters by status only", async () => {
    mockCountAndRows(0);
    await get("?status=qualified");
    expect(query.mock.calls[0][0]).toContain("WHERE status = $1");
    expect(query.mock.calls[0][1]).toEqual(["qualified"]);
  });

  it("filters by source only", async () => {
    mockCountAndRows(0);
    await get("?source=referral");
    expect(query.mock.calls[0][0]).toContain("WHERE source = $1");
    expect(query.mock.calls[0][1]).toEqual(["referral"]);
  });

  it.each([
    ["page=0"],
    ["page=-1"],
    ["page=1.5"],
    ["page=abc"],
    ["page="],
    ["limit=0"],
    ["limit=101"],
    ["limit=abc"],
    ["limit=-5"],
    ["limit=1e1"],
    ["page=99999999999999999999"],
  ])("returns 400 for invalid pagination (%s)", async (qs) => {
    const res = await get(`?${qs}`);

    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe(
      "Page must be positive and limit must be between 1 and 100",
    );
    expect(query).not.toHaveBeenCalled();
  });

  it("accepts the maximum limit of 100", async () => {
    mockCountAndRows(0);
    expect((await get("?limit=100")).status).toBe(200);
  });

  it("returns 400 for an unknown status filter", async () => {
    const res = await get("?status=bogus");
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe("Invalid status filter");
    expect(query).not.toHaveBeenCalled();
  });

  it("returns 400 for an unknown source filter", async () => {
    const res = await get("?source=bogus");
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe("Invalid source filter");
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects an SQL-injection attempt in a filter before it reaches the DB", async () => {
    const res = await get("?status=new'%20OR%201=1--");
    expect(res.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it("returns 500 when the database fails", async () => {
    query.mockRejectedValue(new Error("boom"));
    const res = await get();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, message: "Internal server error" });
  });
});
