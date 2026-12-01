
import { NextRequest, NextResponse } from "next/server";
import pool from "../../../lib/db";
import { authenticate } from "../../../lib/auth";
import { updateLeadSchema } from "../../../lib/validation";

// Allowed status transitions
const allowedTransitions: Record<string, string[]> = {
  new: ["contacted", "qualified", "closed_lost"],
  contacted: ["qualified", "closed_won", "closed_lost"],
  qualified: ["closed_won", "closed_lost"],
  closed_won: [],
  closed_lost: [],
};

type RouteContext = {
  params: Promise<{ id: string }>;
};

// GET /api/leads/:id
export async function GET(
  request: NextRequest,
  { params }: RouteContext
) {
  const authError = authenticate(request);
  if (authError) return authError;

  try {
    const { id } = await params;

    const leadResult = await pool.query(
      "SELECT * FROM leads WHERE id = $1",
      [id]
    );

    if (leadResult.rows.length === 0) {
      return NextResponse.json(
        { success: false, message: "Lead not found" },
        { status: 404 }
      );
    }

    const notesResult = await pool.query(
      `SELECT id, lead_id, note, created_at
       FROM lead_notes
       WHERE lead_id = $1
       ORDER BY created_at DESC`,
      [id]
    );

    return NextResponse.json({
      success: true,
      data: {
        ...leadResult.rows[0],
        notes: notesResult.rows,
      },
    });
  } catch (error) {
    console.error("Fetch lead error:", error);

    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  }
}

// PATCH /api/leads/:id
// Update status, add note, or both
export async function PATCH(
  request: NextRequest,
  { params }: RouteContext
) {
  const authError = authenticate(request);
  if (authError) return authError;

  const client = await pool.connect();

  try {
    const { id } = await params;
    const body = await request.json();

    const validation = updateLeadSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        {
          success: false,
          message: "Validation failed",
          errors: validation.error.flatten(),
        },
        { status: 400 }
      );
    }

    const { status, note } = validation.data;

    await client.query("BEGIN");

    const leadResult = await client.query(
      "SELECT * FROM leads WHERE id = $1 FOR UPDATE",
      [id]
    );

    if (leadResult.rows.length === 0) {
      await client.query("ROLLBACK");

      return NextResponse.json(
        { success: false, message: "Lead not found" },
        { status: 404 }
      );
    }

    const lead = leadResult.rows[0];

    // Check whether the requested status transition is allowed
    if (
      status &&
      status !== lead.status &&
      !allowedTransitions[lead.status]?.includes(status)
    ) {
      await client.query("ROLLBACK");

      return NextResponse.json(
        {
          success: false,
          message: `Cannot change status from ${lead.status} to ${status}`,
        },
        { status: 400 }
      );
    }

    let updatedLead = lead;

    if (status && status !== lead.status) {
      const updateResult = await client.query(
        `UPDATE leads
         SET status = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [status, id]
      );

      updatedLead = updateResult.rows[0];
    } else if (note) {
      // A note also updates the lead's updated_at timestamp
      const updateResult = await client.query(
        `UPDATE leads
         SET updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [id]
      );

      updatedLead = updateResult.rows[0];
    }

    let newNote = null;

    if (note) {
      const noteResult = await client.query(
        `INSERT INTO lead_notes (lead_id, note)
         VALUES ($1, $2)
         RETURNING *`,
        [id, note]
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
    await client.query("ROLLBACK").catch(() => {});
    console.error("Update lead error:", error);

    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}



// DELETE /api/leads/:id
export async function DELETE(
  request: NextRequest,
  { params }: RouteContext
) {
  const authError = authenticate(request);
  if (authError) return authError;

  try {
    const { id } = await params;

    const result = await pool.query(
      `DELETE FROM leads
       WHERE id = $1
       RETURNING id, name`,
      [id]
    );

    if (result.rows.length === 0) {
      return NextResponse.json(
        { success: false, message: "Lead not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Lead deleted successfully",
      data: result.rows[0],
    });
  } catch (error) {
    console.error("Delete lead error:", error);

    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  }
}