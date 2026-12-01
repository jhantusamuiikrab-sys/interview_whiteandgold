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
export function normalizeCanadianPhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");

  let normalized: string;

  if (digits.length === 10) {
    normalized = `1${digits}`;
  } else if (digits.length === 11 && digits.startsWith("1")) {
    normalized = digits;
  } else {
    return null;
  }

  // Canadian/North American area code and exchange
  // must begin with digits 2-9
  if (
    normalized[1] < "2" ||
    normalized[1] > "9" ||
    normalized[4] < "2" ||
    normalized[4] > "9"
  ) {
    return null;
  }

  return `+${normalized}`;
}

// Create lead validation
export const createLeadSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),

  phone: z.string().min(1, "Phone is required"),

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

    note: z.string().trim().min(1, "Note cannot be empty").optional(),
  })
  .refine(
    (data) => data.status !== undefined || data.note !== undefined,
    {
      message: "At least one field (status or note) is required",
    }
  );