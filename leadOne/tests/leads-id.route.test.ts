import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPool } = vi.hoisted(() => ({
  mockPool: { query: vi.fn(), connect: vi.fn() },
}));
vi.mock("@/app/lib/db", () => ({ default: mockPool }));

import { DELETE, GET, PATCH } from "@/app/api/leads/[id]/route";
import { API_KEY, authed, idContext, makeRequest } from "./helpers";

type TestHeaders = Record<string, string>;

const url = (id: string) => `http://localhost/api/leads/${id}`;

const client = { query: vi.fn(), release: vi.fn() };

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

beforeEach(() => {
  vi.stubEnv("API_KEY", API_KEY);
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockPool.connect.mockResolvedValue(client);
});

describe("GET /api/leads/:id", () => {
  const get = (id = "1", headers: TestHeaders = authed()) =>
    GET(makeRequest(url(id), { headers }), idContext(id));

  it("requires authentication", async () => {
    expect((await get("1", {})).status).toBe(401);
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it("returns the lead together with its notes", async () => {
    const lead = { id: "1", name: "Jane Doe", status: "new" };
    const notes = [{ id: "n1", lead_id: "1", note: "Called", created_at: "x" }];
    mockPool.query
      .mockResolvedValueOnce({ rows: [lead] })
      .mockResolvedValueOnce({ rows: notes });

    const res = await get("1");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { ...lead, notes },
    });
    expect(mockPool.query.mock.calls[0][1]).toEqual(["1"]);
    expect(mockPool.query.mock.calls[1][1]).toEqual(["1"]);
  });

  it("returns 404 when the lead does not exist", async () => {
    mockPool.query.mockResolvedValueOnce({ rows: [] });

    const res = await get("999");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      success: false,
      message: "Lead not found",
    });
    expect(mockPool.query).toHaveBeenCalledTimes(1);
  });

  it("returns 500 when the database fails", async () => {
    mockPool.query.mockRejectedValue(new Error("boom"));

    const res = await get("1");

    expect(res.status).toBe(500);
  });
});

describe("PATCH /api/leads/:id", () => {
  const patch = (body: unknown, id = "1", headers: TestHeaders = authed()) =>
    PATCH(
      makeRequest(url(id), { method: "PATCH", headers, body }),
      idContext(id),
    );

  it("requires authentication and does not open a DB connection", async () => {
    const res = await patch({ status: "contacted" }, "1", {});

    expect(res.status).toBe(401);
    expect(mockPool.connect).not.toHaveBeenCalled();
  });

  it("returns 400 for an empty body without starting a transaction", async () => {
    const res = await patch({});

    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe("Validation failed");
    expect(statements()).not.toContain("BEGIN");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("returns 400 for an invalid status value", async () => {
    const res = await patch({ status: "archived" });

    expect(res.status).toBe(400);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("returns 404 and rolls back when the lead does not exist", async () => {
    scriptClient({ "FOR UPDATE": { rows: [] } });

    const res = await patch({ status: "contacted" }, "999");

    expect(res.status).toBe(404);
    expect(statements()).toEqual(["BEGIN", "SELECT", "ROLLBACK"]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("updates the status for an allowed transition", async () => {
    const before = { id: "1", status: "new" };
    const after = { id: "1", status: "contacted" };
    scriptClient({
      "FOR UPDATE": { rows: [before] },
      "SET status": { rows: [after] },
    });

    const res = await patch({ status: "contacted" });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({
      success: true,
      message: "Lead updated successfully",
      data: after,
      note: null,
    });
    expect(statements()).toEqual(["BEGIN", "SELECT", "UPDATE", "COMMIT"]);
    const updateCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes("SET status"),
    );
    expect(updateCall?.[1]).toEqual(["contacted", "1"]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["new", "contacted"],
    ["new", "qualified"],
    ["new", "closed_lost"],
    ["contacted", "qualified"],
    ["contacted", "closed_won"],
    ["contacted", "closed_lost"],
    ["qualified", "closed_won"],
    ["qualified", "closed_lost"],
  ])("allows %s -> %s", async (from, to) => {
    scriptClient({
      "FOR UPDATE": { rows: [{ id: "1", status: from }] },
      "SET status": { rows: [{ id: "1", status: to }] },
    });

    const res = await patch({ status: to });

    expect(res.status).toBe(200);
    expect(statements()).toContain("COMMIT");
  });

  it.each([
    ["new", "closed_won"],
    ["contacted", "new"],
    ["qualified", "new"],
    ["qualified", "contacted"],
    ["closed_won", "new"],
    ["closed_won", "closed_lost"],
    ["closed_lost", "new"],
    ["closed_lost", "contacted"],
  ])("rejects %s -> %s and rolls back", async (from, to) => {
    scriptClient({ "FOR UPDATE": { rows: [{ id: "1", status: from }] } });

    const res = await patch({ status: to });

    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe(
      `Cannot change status from ${from} to ${to}`,
    );
    expect(statements()).toEqual(["BEGIN", "SELECT", "ROLLBACK"]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("treats setting the same status as a no-op (no UPDATE)", async () => {
    const lead = { id: "1", status: "contacted" };
    scriptClient({ "FOR UPDATE": { rows: [lead] } });

    const res = await patch({ status: "contacted" });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data).toEqual(lead);
    expect(json.note).toBeNull();
    expect(statements()).toEqual(["BEGIN", "SELECT", "COMMIT"]);
  });

  it("allows same-status even for terminal states", async () => {
    scriptClient({
      "FOR UPDATE": { rows: [{ id: "1", status: "closed_won" }] },
    });

    const res = await patch({ status: "closed_won" });

    expect(res.status).toBe(200);
  });

  it("adds a note and touches updated_at when only a note is given", async () => {
    const lead = { id: "1", status: "new" };
    const note = { id: "n1", lead_id: "1", note: "Left voicemail" };
    scriptClient({
      "FOR UPDATE": { rows: [lead] },
      "SET updated_at": { rows: [lead] },
      "INSERT INTO lead_notes": { rows: [note] },
    });

    const res = await patch({ note: "Left voicemail" });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.note).toEqual(note);
    expect(json.data).toEqual(lead);
    expect(statements()).toEqual([
      "BEGIN",
      "SELECT",
      "UPDATE",
      "INSERT",
      "COMMIT",
    ]);
    const insertCall = client.query.mock.calls.find(([sql]) =>
      String(sql).includes("INSERT INTO lead_notes"),
    );
    expect(insertCall?.[1]).toEqual(["1", "Left voicemail"]);
  });

  it("updates status and adds a note in one transaction", async () => {
    const after = { id: "1", status: "qualified" };
    const note = { id: "n1", note: "Pre-approved" };
    scriptClient({
      "FOR UPDATE": { rows: [{ id: "1", status: "contacted" }] },
      "SET status": { rows: [after] },
      "INSERT INTO lead_notes": { rows: [note] },
    });

    const res = await patch({ status: "qualified", note: "Pre-approved" });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data).toEqual(after);
    expect(json.note).toEqual(note);
    expect(statements()).toEqual([
      "BEGIN",
      "SELECT",
      "UPDATE",
      "INSERT",
      "COMMIT",
    ]);
  });

  it("does not insert the note when the status transition is rejected", async () => {
    scriptClient({
      "FOR UPDATE": { rows: [{ id: "1", status: "closed_won" }] },
    });

    const res = await patch({ status: "new", note: "Reopening" });

    expect(res.status).toBe(400);
    expect(statements()).not.toContain("INSERT");
    expect(statements()).not.toContain("COMMIT");
  });

  it("rolls back, returns 500 and releases the client on a mid-transaction error", async () => {
    scriptClient({
      "FOR UPDATE": { rows: [{ id: "1", status: "new" }] },
      "SET status": new Error("deadlock"),
    });

    const res = await patch({ status: "contacted" });

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      success: false,
      message: "Internal server error",
    });
    expect(statements()).toContain("ROLLBACK");
    expect(statements()).not.toContain("COMMIT");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("still returns 500 and releases when ROLLBACK itself fails", async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes("FOR UPDATE")) throw new Error("boom");
      if (sql.includes("ROLLBACK")) throw new Error("rollback failed");
      return { rows: [] };
    });

    const res = await patch({ status: "contacted" });

    expect(res.status).toBe(500);
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});

describe("DELETE /api/leads/:id", () => {
  const del = (id = "1", headers: TestHeaders = authed()) =>
  DELETE(makeRequest(url(id), { method: "DELETE", headers }), idContext(id));

  it("requires authentication", async () => {
    expect((await del("1", {})).status).toBe(401);
    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it("deletes the lead and returns its id and name", async () => {
    mockPool.query.mockResolvedValue({ rows: [{ id: "1", name: "Jane Doe" }] });

    const res = await del("1");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      message: "Lead deleted successfully",
      data: { id: "1", name: "Jane Doe" },
    });
    expect(mockPool.query.mock.calls[0][0]).toContain("DELETE FROM leads");
    expect(mockPool.query.mock.calls[0][1]).toEqual(["1"]);
  });

  it("returns 404 when the lead does not exist", async () => {
    mockPool.query.mockResolvedValue({ rows: [] });

    const res = await del("999");

    expect(res.status).toBe(404);
    expect((await res.json()).message).toBe("Lead not found");
  });

  it("returns 500 when the database fails", async () => {
    mockPool.query.mockRejectedValue(new Error("boom"));

    expect((await del("1")).status).toBe(500);
  });
});
