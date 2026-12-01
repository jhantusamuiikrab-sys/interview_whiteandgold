import { z } from "zod";

export const leadSources = [
  "website",
  "instagram",
  "facebook",
  "phone",
  "referral",
] as const;

export const leadStatuses = [
  "new",
  "contacted",
  "qualified",
  "closed_won",
  "closed_lost",
] as const;

// Normalize Canadian phone numbers
export function normalizeCanadianPhone(input: string): string {
  const digits = input.replace(/\D/g, "");
  const match = digits.match(/^1?([2-9]\d{2}[2-9]\d{6})$/);

  if (!match) {
    throw new Error("Invalid Canadian phone number");
  }

  return `+1${match[1]}`;
}

// Create lead validation
export const createLeadSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name cannot exceed 100 characters"),

  phone: z
    .string()
    .trim()
    .min(10, "Phone number is too short")
    .max(20, "Phone number is too long"),

  email: z
    .string()
    .trim()
    .email("Invalid email address")
    .or(z.literal(""))
    .optional(),

  source: z.enum(leadSources),

  budget: z.number().min(0, "Budget cannot be negative").optional(),

  looking_for: z.string().max(500).optional(),
});

// Update lead validation
export const updateLeadSchema = z
  .object({
    status: z.enum(leadStatuses).optional(),

    note: z
      .string()
      .trim()
      .min(1, "Note cannot be empty")
      .max(2000, "Note cannot exceed 2000 characters")
      .optional(),
  })
  .refine(
    (data) => data.status !== undefined || data.note !== undefined,
    {
      message: "Provide a status or note to update",
    }
  );
