import { describe, expect, it } from "vitest";
import {
  createLeadSchema,
  normalizeCanadianPhone,
  updateLeadSchema,
} from "@/app/lib/validation";

describe("normalizeCanadianPhone", () => {
  it.each([
    ["4165550123", "+14165550123"],
    ["416-555-0123", "+14165550123"],
    ["(416) 555-0123", "+14165550123"],
    ["416.555.0123", "+14165550123"],
    ["1 416 555 0123", "+14165550123"],
    ["+1 (416) 555-0123", "+14165550123"],
    ["14165550123", "+14165550123"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(normalizeCanadianPhone(input)).toBe(expected);
  });

  it.each([
    ["too short", "555-0123"],
    ["too long", "141655501234"],
    ["empty", ""],
    ["letters only", "abcdefghij"],
    ["11 digits not starting with 1", "24165550123"],
    ["area code starting with 0", "0165550123"],
    ["area code starting with 1", "1165550123"],
    ["exchange starting with 0", "4160550123"],
    ["exchange starting with 1", "4161550123"],
  ])("rejects %s", (_label, input) => {
    expect(() => normalizeCanadianPhone(input)).toThrow(
      "Invalid Canadian phone number",
    );
  });
});

describe("createLeadSchema", () => {
  const valid = {
    name: "Jane Doe",
    phone: "416-555-0123",
    source: "website",
  };

  it("accepts a minimal valid lead", () => {
    expect(createLeadSchema.safeParse(valid).success).toBe(true);
  });

  it("accepts all optional fields", () => {
    const result = createLeadSchema.safeParse({
      ...valid,
      email: "jane@example.com",
      budget: 500000,
      looking_for: "3 bed condo",
    });
    expect(result.success).toBe(true);
  });

  it("trims name and phone", () => {
    const result = createLeadSchema.parse({
      ...valid,
      name: "  Jane Doe  ",
      phone: "  416-555-0123  ",
    });
    expect(result.name).toBe("Jane Doe");
    expect(result.phone).toBe("416-555-0123");
  });

  it("allows an empty-string email", () => {
    expect(createLeadSchema.safeParse({ ...valid, email: "" }).success).toBe(
      true,
    );
  });

  it("allows a zero budget", () => {
    expect(createLeadSchema.safeParse({ ...valid, budget: 0 }).success).toBe(
      true,
    );
  });

  it.each([
    ["missing name", { ...valid, name: undefined }],
    ["name too short", { ...valid, name: "J" }],
    ["name too long", { ...valid, name: "x".repeat(101) }],
    ["whitespace-only name", { ...valid, name: "   " }],
    ["missing phone", { ...valid, phone: undefined }],
    ["phone too short", { ...valid, phone: "123456789" }],
    ["phone too long", { ...valid, phone: "1".repeat(26) }],
    ["invalid email", { ...valid, email: "not-an-email" }],
    ["missing source", { ...valid, source: undefined }],
    ["unknown source", { ...valid, source: "tiktok" }],
    ["negative budget", { ...valid, budget: -1 }],
    ["string budget", { ...valid, budget: "1000" }],
    ["looking_for too long", { ...valid, looking_for: "x".repeat(501) }],
  ])("rejects %s", (_label, input) => {
    expect(createLeadSchema.safeParse(input).success).toBe(false);
  });

  it.each(["website", "instagram", "facebook", "phone", "referral"])(
    "accepts source %s",
    (source) => {
      expect(createLeadSchema.safeParse({ ...valid, source }).success).toBe(
        true,
      );
    },
  );
});

describe("updateLeadSchema", () => {
  it("accepts a status only", () => {
    expect(updateLeadSchema.safeParse({ status: "contacted" }).success).toBe(
      true,
    );
  });

  it("accepts a note only", () => {
    expect(updateLeadSchema.safeParse({ note: "Called back" }).success).toBe(
      true,
    );
  });

  it("accepts status and note together", () => {
    expect(
      updateLeadSchema.safeParse({ status: "qualified", note: "Good fit" })
        .success,
    ).toBe(true);
  });

  it("rejects an empty object with the custom message", () => {
    const result = updateLeadSchema.safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe(
        "Provide a status or note to update",
      );
    }
  });

  it.each([
    ["unknown status", { status: "archived" }],
    ["empty note", { note: "" }],
    ["whitespace-only note", { note: "   " }],
    ["note too long", { note: "x".repeat(2001) }],
  ])("rejects %s", (_label, input) => {
    expect(updateLeadSchema.safeParse(input).success).toBe(false);
  });

  it.each(["new", "contacted", "qualified", "closed_won", "closed_lost"])(
    "accepts status %s",
    (status) => {
      expect(updateLeadSchema.safeParse({ status }).success).toBe(true);
    },
  );
});
