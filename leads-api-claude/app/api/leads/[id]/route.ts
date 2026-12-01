import { NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";
import pool from "@/lib/db";
import { authenticate } from "@/lib/auth";
import { errorResponse, readJson, serverError } from "@/lib/http";
import {
  allowedTransitions,
  isUuid,
  updateLeadSchema,
  type LeadStatus,
} from "@/lib/validation";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const invalidId = () => errorResponse(400, "Invalid lead id");

// GET /api/leads/:id
export async function GET(request: NextRequest, { params }: RouteContext) {
  const authError = authenticate(request);
  if (authError) return authError;

  const { id } = await params;
  if (!isUuid(id)) return invalidId();

  try {
    const leadResult = await pool.query("SELECT * FROM leads WHERE id = $1", [
      id,
    ]);

    if (leadResult.rows.length === 0) {
      return errorResponse(404, "Lead not found");
    }

    const notesResult = await pool.query(
      `SELECT id, lead_id, note, created_at
       FROM lead_notes
       WHERE lead_id = $1
       ORDER BY created_at DESC`,
      [id],
    );

    return NextResponse.json({
      success: true,
      data: { ...leadResult.rows[0], notes: notesResult.rows },
    });
  } catch (error) {
    console.error("Fetch lead error:", error);
    return serverError();
  }
}

// PATCH /api/leads/:id - change status and/or add a note
export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const authError = authenticate(request);
  if (authError) return authError;

  const { id } = await params;
  if (!isUuid(id)) return invalidId();

  const body = await readJson(request);
  if (!body.ok) {
    return errorResponse(400, "Request body must be valid JSON");
  }

  const validation = updateLeadSchema.safeParse(body.data);
  if (!validation.success) {
    return errorResponse(400, "Validation failed", {
      errors: validation.error.flatten(),
    });
  }

  const { status, note } = validation.data;

  let client: PoolClient | undefined;

  try {
    client = await pool.connect();
    await client.query("BEGIN");

    // Lock the row so two agents can't race each other through a transition.
    const leadResult = await client.query(
      "SELECT * FROM leads WHERE id = $1 FOR UPDATE",
      [id],
    );

    if (leadResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return errorResponse(404, "Lead not found");
    }

    const lead = leadResult.rows[0];
    const current = lead.status as LeadStatus;
    const statusChanges = status !== undefined && status !== current;

    if (statusChanges && !allowedTransitions[current].includes(status)) {
      await client.query("ROLLBACK");
      return errorResponse(
        400,
        `Cannot change status from ${current} to ${status}`,
        { allowed_transitions: allowedTransitions[current] },
      );
    }

    let updatedLead = lead;

    if (statusChanges) {
      const updated = await client.query(
        `UPDATE leads SET status = $1, updated_at = NOW()
         WHERE id = $2 RETURNING *`,
        [status, id],
      );
      updatedLead = updated.rows[0];
    } else if (note) {
      // Adding a note also bumps the lead's updated_at
      const updated = await client.query(
        `UPDATE leads SET updated_at = NOW() WHERE id = $1 RETURNING *`,
        [id],
      );
      updatedLead = updated.rows[0];
    }

    let newNote = null;

    if (note) {
      const noteResult = await client.query(
        `INSERT INTO lead_notes (lead_id, note) VALUES ($1, $2) RETURNING *`,
        [id, note],
      );
      newNote = noteResult.rows[0];
    }

    await client.query("COMMIT");

    return NextResponse.json({
      success: true,
      message: "Lead updated successfully",
      data: updatedLead,
      note: newNote,
    });
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => {});
    console.error("Update lead error:", error);
    return serverError();
  } finally {
    client?.release();
  }
}

// DELETE /api/leads/:id (used by the dashboard; not part of the assessment spec)
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const authError = authenticate(request);
  if (authError) return authError;

  const { id } = await params;
  if (!isUuid(id)) return invalidId();

  try {
    const result = await pool.query(
      "DELETE FROM leads WHERE id = $1 RETURNING id, name",
      [id],
    );

    if (result.rows.length === 0) {
      return errorResponse(404, "Lead not found");
    }

    return NextResponse.json({
      success: true,
      message: "Lead deleted successfully",
      data: result.rows[0],
    });
  } catch (error) {
    console.error("Delete lead error:", error);
    return serverError();
  }
}
