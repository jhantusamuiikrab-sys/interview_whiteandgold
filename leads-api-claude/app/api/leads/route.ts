import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { authenticate } from "@/lib/auth";
import { errorResponse, readJson, serverError } from "@/lib/http";
import {
  createLeadSchema,
  leadSources,
  leadStatuses,
  normalizeCanadianPhone,
} from "@/lib/validation";

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

// POST /api/leads - Create a new lead
export async function POST(request: NextRequest) {
  const authError = authenticate(request);
  if (authError) return authError;

  const body = await readJson(request);
  if (!body.ok) {
    return errorResponse(400, "Request body must be valid JSON");
  }

  const validation = createLeadSchema.safeParse(body.data);
  if (!validation.success) {
    return errorResponse(400, "Validation failed", {
      errors: validation.error.flatten(),
    });
  }

  const data = validation.data;

  const phone = normalizeCanadianPhone(data.phone);
  if (!phone) {
    return errorResponse(400, "Validation failed", {
      errors: {
        formErrors: [],
        fieldErrors: { phone: ["Invalid Canadian phone number"] },
      },
    });
  }

  try {
    // Duplicates are detected by the normalized phone number (UNIQUE in the DB).
    // ON CONFLICT keeps this race-safe when two identical requests arrive together.
    const result = await pool.query(
      `INSERT INTO leads
        (name, phone, email, source, budget, looking_for)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (phone) DO NOTHING
       RETURNING *`,
      [
        data.name,
        phone,
        data.email || null,
        data.source,
        data.budget ?? null,
        data.looking_for || null,
      ],
    );

    if (result.rows.length === 0) {
      const existing = await pool.query(
        "SELECT id FROM leads WHERE phone = $1",
        [phone],
      );

      return errorResponse(409, "A lead with this phone number already exists", {
        existing_lead_id: existing.rows[0]?.id ?? null,
      });
    }

    return NextResponse.json(
      {
        success: true,
        message: "Lead created successfully",
        data: result.rows[0],
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Create lead error:", error);
    return serverError();
  }
}

function parsePositiveInt(value: string | null, fallback: number) {
  if (value === null) return fallback;
  return /^\d+$/.test(value) ? Number(value) : NaN;
}

// GET /api/leads - List leads with filtering and pagination
export async function GET(request: NextRequest) {
  const authError = authenticate(request);
  if (authError) return authError;

  const { searchParams } = new URL(request.url);

  const page = parsePositiveInt(searchParams.get("page"), 1);
  const limit = parsePositiveInt(searchParams.get("limit"), DEFAULT_LIMIT);
  const status = searchParams.get("status");
  const source = searchParams.get("source");

  if (
    !Number.isSafeInteger(page) ||
    !Number.isSafeInteger(limit) ||
    page < 1 ||
    limit < 1 ||
    limit > MAX_LIMIT
  ) {
    return errorResponse(
      400,
      `Page must be positive and limit must be between 1 and ${MAX_LIMIT}`,
    );
  }

  if (status && !(leadStatuses as readonly string[]).includes(status)) {
    return errorResponse(400, "Invalid status filter");
  }

  if (source && !(leadSources as readonly string[]).includes(source)) {
    return errorResponse(400, "Invalid source filter");
  }

  try {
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

    const countResult = await pool.query(
      `SELECT COUNT(*) FROM leads ${whereClause}`,
      values,
    );

    const total = Number(countResult.rows[0].count);
    const offset = (page - 1) * limit;

    // id is a tie-breaker so pages stay stable when created_at values collide.
    const result = await pool.query(
      `SELECT * FROM leads
       ${whereClause}
       ORDER BY created_at DESC, id DESC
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
    return serverError();
  }
}
