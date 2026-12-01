import pool from "@/lib/db";
import { DELETE, GET, PATCH } from "@/app/api/leads/[id]/route";
import { allowedTransitions, leadStatuses } from "@/lib/validation";
import { API_KEY, LEAD_ID, authed, idContext, makeRequest, useEnv } from "./helpers";

jest.mock("@/lib/db", () => ({
  __esModule: true,
  default: { query: jest.fn(), connect: jest.fn() },
}));
const mockPool = jest.mocked(pool);
const query = mockPool.query as unknown as jest.Mock;
const connect = mockPool.connect as unknown as jest.Mock;

const url = (id: string) => `http://localhost/api/leads/${id}`;
const client = { query: jest.fn(), release: jest.fn() };

/**
 * Script the transactional client by matching on a fragment of the SQL.
 * Anything not listed (BEGIN, COMMIT, ROLLBACK) resolves to empty rows.
 */
function scriptClient(responses: Record<string, unknown>) {
  client.query.mockImplementation(async (sql: string) => {
    for (const [fragment, result] of Object.entries(responses)) {
      if (sql.includes(fragment)) {
        if (result instanceof Error) throw result;
        return result;
      }
    }
    return { rows: [] };
  });
}

/** First keyword of each SQL statement run on the client, in order. */
const statements = () =>
  client.query.mock.calls.map(([sql]) => String(sql).trim().split(/\s+/)[0]);

useEnv({ API_KEY });

beforeEach(() => {
  connect.mockResolvedValue(client);
});

describe("GET /api/leads/:id", () => {
  const get = (id = LEAD_ID, headers: Record<string, string> = authed()) =>
    GET(makeRequest(url(id), { headers }), idContext(id));

  it("returns 401 without an API key", async () => {
    expect((await get(LEAD_ID, {})).status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });

  it("returns the lead together with its notes", async () => {
    const lead = { id: LEAD_ID, name: "Jane Doe", status: "new" };
    const notes = [{ id: "n1", lead_id: LEAD_ID, note: "Called", created_at: "x" }];
    query.mockResolvedValueOnce({ rows: [lead] }).mockResolvedValueOnce({ rows: notes });

    const res = await get();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { ...lead, notes } });
    expect(query.mock.calls[0][1]).toEqual([LEAD_ID]);
    expect(query.mock.calls[1][1]).toEqual([LEAD_ID]);
  });

  it("returns an empty notes array when the lead has none", async () => {
    query.mockResolvedValueOnce({ rows: [{ id: LEAD_ID }] }).mockResolvedValueOnce({ rows: [] });
    expect((await (await get()).json()).data.notes).toEqual([]);
  });

  it("returns 404 when the lead does not exist (and skips the notes query)", async () => {
    query.mockResolvedValueOnce({ rows: [] });

    const res = await get();

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, message: "Lead not found" });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it.each(["1", "abc", "not-a-uuid", "1;DROP TABLE leads"])(
    "returns 400 (not a DB error) for the malformed id %j",
    async (id) => {
      const res = await get(id);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ success: false, message: "Invalid lead id" });
      expect(query).not.toHaveBeenCalled();
    },
  );

  it("returns 500 when the database fails", async () => {
    query.mockRejectedValue(new Error("boom"));
    const res = await get();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, message: "Internal server error" });
  });
});

describe("PATCH /api/leads/:id", () => {
  const patch = (
    body: unknown,
    { id = LEAD_ID, headers = authed() as Record<string, string> } = {},
  ) => PATCH(makeRequest(url(id), { method: "PATCH", headers, body }), idContext(id));

  const lead = (status: string) => ({ id: LEAD_ID, name: "Jane", status });

  it("returns 401 without a key and never opens a DB connection", async () => {
    expect((await patch({ status: "contacted" }, { headers: {} })).status).toBe(401);
    expect(connect).not.toHaveBeenCalled();
  });

  it("returns 400 for a malformed id without opening a connection", async () => {
    const res = await patch({ status: "contacted" }, { id: "42" });
    expect(res.status).toBe(400);
    expect(connect).not.toHaveBeenCalled();
  });

  it("returns 400 for an empty body without opening a connection", async () => {
    const res = await patch({});
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(json.message).toBe("Validation failed");
    expect(connect).not.toHaveBeenCalled();
  });

  it("returns 400 (not 500) for invalid JSON", async () => {
    const res = await patch("{oops");
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe("Request body must be valid JSON");
    expect(connect).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid status value", { status: "won" }],
    ["empty note", { note: "" }],
    ["whitespace-only note", { note: "   " }],
    ["non-string note", { note: 123 }],
  ])("returns 400 for %s", async (_label, body) => {
    const res = await patch(body);
    expect(res.status).toBe(400);
    expect(connect).not.toHaveBeenCalled();
  });

  it("returns 404 and rolls back when the lead does not exist", async () => {
    scriptClient({ "FOR UPDATE": { rows: [] } });

    const res = await patch({ status: "contacted" });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, message: "Lead not found" });
    expect(statements()).toEqual(["BEGIN", "SELECT", "ROLLBACK"]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  describe("status transitions", () => {
    const allowedPairs = leadStatuses.flatMap((from) =>
      allowedTransitions[from].map((to) => [from, to] as const),
    );
    const forbiddenPairs = leadStatuses.flatMap((from) =>
      leadStatuses
        .filter((to) => to !== from && !allowedTransitions[from].includes(to))
        .map((to) => [from, to] as const),
    );

    it.each(allowedPairs)("allows %s -> %s", async (from, to) => {
      scriptClient({
        "FOR UPDATE": { rows: [lead(from)] },
        "UPDATE leads": { rows: [lead(to)] },
      });

      const res = await patch({ status: to });
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json).toMatchObject({
        success: true,
        message: "Lead updated successfully",
        data: { status: to },
        note: null,
      });
      expect(statements()).toEqual(["BEGIN", "SELECT", "UPDATE", "COMMIT"]);
      const updateCall = client.query.mock.calls.find(([sql]) => /UPDATE leads/.test(sql));
      expect(updateCall?.[1]).toEqual([to, LEAD_ID]);
    });

    it.each(forbiddenPairs)("rejects %s -> %s with 400 and rolls back", async (from, to) => {
      scriptClient({ "FOR UPDATE": { rows: [lead(from)] } });

      const res = await patch({ status: to });
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.message).toBe(`Cannot change status from ${from} to ${to}`);
      expect(json.allowed_transitions).toEqual(allowedTransitions[from]);
      expect(statements()).toEqual(["BEGIN", "SELECT", "ROLLBACK"]);
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it.each(leadStatuses)("treats re-sending the current status (%s) as a no-op", async (s) => {
      scriptClient({ "FOR UPDATE": { rows: [lead(s)] } });

      const res = await patch({ status: s });

      expect(res.status).toBe(200);
      expect(statements()).toEqual(["BEGIN", "SELECT", "COMMIT"]);
    });
  });

  describe("notes", () => {
    it("adds a note and touches updated_at when only a note is given", async () => {
      const note = { id: "n1", lead_id: LEAD_ID, note: "Left voicemail" };
      scriptClient({
        "FOR UPDATE": { rows: [lead("contacted")] },
        "UPDATE leads": { rows: [lead("contacted")] },
        "INSERT INTO lead_notes": { rows: [note] },
      });

      const res = await patch({ note: "  Left voicemail  " });
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.note).toEqual(note);
      expect(json.data.status).toBe("contacted");
      expect(statements()).toEqual(["BEGIN", "SELECT", "UPDATE", "INSERT", "COMMIT"]);
      const insert = client.query.mock.calls.find(([sql]) => /INSERT INTO lead_notes/.test(sql));
      expect(insert?.[1]).toEqual([LEAD_ID, "Left voicemail"]); // trimmed
    });

    it("updates status and adds a note in one transaction", async () => {
      scriptClient({
        "FOR UPDATE": { rows: [lead("new")] },
        "UPDATE leads": { rows: [lead("qualified")] },
        "INSERT INTO lead_notes": { rows: [{ id: "n1", note: "Pre-approved" }] },
      });

      const res = await patch({ status: "qualified", note: "Pre-approved" });
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.data.status).toBe("qualified");
      expect(json.note).toMatchObject({ note: "Pre-approved" });
      expect(statements()).toEqual(["BEGIN", "SELECT", "UPDATE", "INSERT", "COMMIT"]);
    });

    it("does not insert the note when the status transition is rejected", async () => {
      scriptClient({ "FOR UPDATE": { rows: [lead("closed_won")] } });

      const res = await patch({ status: "new", note: "reopen" });

      expect(res.status).toBe(400);
      expect(statements()).not.toContain("INSERT");
      expect(statements()).toContain("ROLLBACK");
    });

    it("allows notes on closed leads (only status is frozen)", async () => {
      scriptClient({
        "FOR UPDATE": { rows: [lead("closed_lost")] },
        "UPDATE leads": { rows: [lead("closed_lost")] },
        "INSERT INTO lead_notes": { rows: [{ id: "n1" }] },
      });
      expect((await patch({ note: "Went with another agent" })).status).toBe(200);
    });
  });

  describe("failures", () => {
    it("rolls back, returns 500 and releases the client on a mid-transaction error", async () => {
      scriptClient({
        "FOR UPDATE": { rows: [lead("new")] },
        "UPDATE leads": new Error("deadlock detected"),
      });

      const res = await patch({ status: "contacted" });
      const text = await res.text();

      expect(res.status).toBe(500);
      expect(JSON.parse(text)).toEqual({ success: false, message: "Internal server error" });
      expect(text).not.toContain("deadlock");
      expect(statements()).toContain("ROLLBACK");
      expect(statements()).not.toContain("COMMIT");
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it("still returns 500 and releases when ROLLBACK itself fails", async () => {
      scriptClient({
        "FOR UPDATE": new Error("connection lost"),
        ROLLBACK: new Error("rollback failed"),
      });

      const res = await patch({ status: "contacted" });

      expect(res.status).toBe(500);
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it("returns 500 when a connection cannot be acquired", async () => {
      connect.mockRejectedValue(new Error("pool exhausted"));
      const res = await patch({ status: "contacted" });
      expect(res.status).toBe(500);
      expect(client.release).not.toHaveBeenCalled();
    });
  });
});

describe("DELETE /api/leads/:id", () => {
  const del = (id = LEAD_ID, headers: Record<string, string> = authed()) =>
    DELETE(makeRequest(url(id), { method: "DELETE", headers }), idContext(id));

  it("returns 401 without an API key", async () => {
    expect((await del(LEAD_ID, {})).status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });

  it("deletes the lead and returns its id and name", async () => {
    query.mockResolvedValue({ rows: [{ id: LEAD_ID, name: "Jane" }] });

    const res = await del();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      message: "Lead deleted successfully",
      data: { id: LEAD_ID, name: "Jane" },
    });
    expect(query.mock.calls[0][1]).toEqual([LEAD_ID]);
  });

  it("returns 404 when the lead does not exist", async () => {
    query.mockResolvedValue({ rows: [] });
    expect((await del()).status).toBe(404);
  });

  it("returns 400 for a malformed id", async () => {
    expect((await del("nope")).status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it("returns 500 when the database fails", async () => {
    query.mockRejectedValue(new Error("boom"));
    expect((await del()).status).toBe(500);
  });
});
