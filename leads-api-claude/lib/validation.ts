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

export type LeadSource = (typeof leadSources)[number];
export type LeadStatus = (typeof leadStatuses)[number];

/** Which status moves are allowed. closed_* are terminal. */
export const allowedTransitions: Record<LeadStatus, readonly LeadStatus[]> = {
  new: ["contacted", "qualified", "closed_lost"],
  contacted: ["qualified", "closed_won", "closed_lost"],
  qualified: ["closed_won", "closed_lost"],
  closed_won: [],
  closed_lost: [],
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: string) => UUID_RE.test(value);

/**
 * Normalizes any common way of writing a Canadian/NANP number to E.164
 * ("+14165550123"). Returns null when the number is not valid.
 */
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

  // Area code and exchange must each start with 2-9.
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

const MAX_BUDGET = 9_999_999_999.99; // numeric(12,2)

export const createLeadSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),

  phone: z.string().trim().min(1, "Phone is required"),

  // Empty string and null are treated as "no email".
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Invalid email address")
    .max(254)
    .or(z.literal(""))
    .nullish(),

  source: z.enum(leadSources, {
    message: `Source must be one of: ${leadSources.join(", ")}`,
  }),

  budget: z
    .number()
    .min(0, "Budget cannot be negative")
    .max(MAX_BUDGET, "Budget is too large")
    .nullish(),

  looking_for: z.string().trim().max(500).nullish(),
});

export const updateLeadSchema = z
  .object({
    status: z
      .enum(leadStatuses, {
        message: `Status must be one of: ${leadStatuses.join(", ")}`,
      })
      .optional(),

    note: z
      .string()
      .trim()
      .min(1, "Note cannot be empty")
      .max(2000, "Note is too long")
      .optional(),
  })
  .refine((data) => data.status !== undefined || data.note !== undefined, {
    message: "At least one field (status or note) is required",
  });
