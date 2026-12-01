import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPool } = vi.hoisted(() => ({
  mockPool: { query: vi.fn(), connect: vi.fn() },
}));
vi.mock("@/app/lib/db", () => ({ default: mockPool }));

import { GET } from "@/app/api/health/route";

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("returns 200 with the database time when connected", async () => {
    mockPool.query.mockResolvedValue({
      rows: [{ now: "2026-12-01T10:00:00.000Z" }],
    });

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      message: "Database connected successfully",
      time: "2026-12-01T10:00:00.000Z",
    });
    expect(mockPool.query).toHaveBeenCalledWith("SELECT NOW()");
  });

  it("returns 503 when the database is unreachable", async () => {
    mockPool.query.mockRejectedValue(new Error("ECONNREFUSED"));

    const res = await GET();

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      success: false,
      message: "Database connection failed",
    });
  });
});
