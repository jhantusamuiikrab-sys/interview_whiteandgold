import { NextRequest, NextResponse } from "next/server";
import pool from "../../lib/db";
import { authenticate } from "../../lib/auth";
import { createLeadSchema, normalizeCanadianPhone } from "../../lib/validation";

// POST /api/leads - Create a new lead
export async function POST(request: NextRequest) {
  const authError = authenticate(request);
  if (authError) return authError;

  try {
    const body = await request.json();

    const validation = createLeadSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        {
          success: false,
          message: "Validation failed",
          errors: validation.error.issues,
        },
        { status: 400 },
      );
    }

    const data = validation.data;

    let phone: string;

    try {
      const normalizedPhone = normalizeCanadianPhone(data.phone);
      if (!normalizedPhone) {
        throw new Error("Invalid Canadian phone number");
      }
      phone = normalizedPhone;
    } catch {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid Canadian phone number",
        },
        { status: 400 },
      );
    }

    const result = await pool.query(
      `INSERT INTO leads
        (name, phone, email, source, budget, looking_for)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        data.name,
        phone,
        data.email || null,
        data.source,
        data.budget ?? null,
        data.looking_for ?? null,
      ],
    );

    return NextResponse.json(
      {
        success: true,
        message: "Lead created successfully",
        data: result.rows[0],
      },
      { status: 201 },
    );
  } catch (error: any) {
    // PostgreSQL unique violation
    if (error.code === "23505") {
      return NextResponse.json(
        {
          success: false,
          message: "A lead with this phone number already exists",
        },
        { status: 409 },
      );
    }

    console.error("Create lead error:", error);

    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 },
    );
  }
}

// GET /api/leads - Fetch leads with filtering and pagination
export async function GET(request: NextRequest) {
  const authError = authenticate(request);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);

    const page = Number(searchParams.get("page") ?? 1);
    const limit = Number(searchParams.get("limit") ?? 10);
    const status = searchParams.get("status");
    const source = searchParams.get("source");

    if (
      !Number.isInteger(page) ||
      !Number.isInteger(limit) ||
      page < 1 ||
      limit < 1 ||
      limit > 100
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Page must be positive and limit must be between 1 and 100",
        },
        { status: 400 },
      );
    }

    const validStatuses = [
      "new",
      "contacted",
      "qualified",
      "closed_won",
      "closed_lost",
    ];

    const validSources = [
      "website",
      "instagram",
      "facebook",
      "phone",
      "referral",
    ];

    if (status && !validStatuses.includes(status)) {
      return NextResponse.json(
        { success: false, message: "Invalid status filter" },
        { status: 400 },
      );
    }

    if (source && !validSources.includes(source)) {
      return NextResponse.json(
        { success: false, message: "Invalid source filter" },
        { status: 400 },
      );
    }

    const conditions: string[] = [];
    const values: (string | number)[] = [];

    if (status) {
      values.push(status);
      conditions.push(`status = $${values.length}`);
    }

    if (source) {
      values.push(source);
      conditions.push(`source = $${values.length}`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    // Get total matching records
    const countResult = await pool.query(
      `SELECT COUNT(*) FROM leads ${whereClause}`,
      values,
    );

    const total = Number(countResult.rows[0].count);
    const offset = (page - 1) * limit;

    // Fetch the requested page
    const result = await pool.query(
      `SELECT * FROM leads
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${values.length + 1}
       OFFSET $${values.length + 2}`,
      [...values, limit, offset],
    );

    return NextResponse.json({
      success: true,
      data: result.rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNextPage: page * limit < total,
        hasPreviousPage: page > 1,
      },
    });
  } catch (error) {
    console.error("Fetch leads error:", error);

    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 },
    );
  }
}
