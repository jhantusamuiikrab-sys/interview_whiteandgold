import pool from "@/lib/db";
import { GET } from "@/app/api/health/route";
import { useEnv } from "./helpers";

jest.mock("@/lib/db", () => ({
  __esModule: true,
  default: { query: jest.fn(), connect: jest.fn() },
}));
const mockPool = jest.mocked(pool);

describe("GET /api/health", () => {
  useEnv({});

  it("returns 200 with the database time when connected", async () => {
    mockPool.query.mockResolvedValue({ rows: [{ now: "2026-12-01T10:00:00.000Z" }] } as never);

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      message: "Database connected successfully",
      time: "2026-12-01T10:00:00.000Z",
    });
  });

  it("returns 503 without leaking the underlying error", async () => {
    mockPool.query.mockRejectedValue(new Error("password authentication failed"));

    const res = await GET();
    const text = await res.text();

    expect(res.status).toBe(503);
    expect(JSON.parse(text)).toEqual({
      success: false,
      message: "Database connection failed",
    });
    expect(text).not.toContain("password");
  });
});
