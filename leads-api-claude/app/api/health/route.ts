import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { errorResponse } from "@/lib/http";

// GET /api/health - liveness + database connectivity (no API key needed)
export async function GET() {
  try {
    const result = await pool.query("SELECT NOW()");

    return NextResponse.json({
      success: true,
      message: "Database connected successfully",
      time: result.rows[0].now,
    });
  } catch (error) {
    console.error("Database connection failed:", error);
    return errorResponse(503, "Database connection failed");
  }
}
