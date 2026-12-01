import {
  allowedTransitions,
  createLeadSchema,
  isUuid,
  leadStatuses,
  normalizeCanadianPhone,
  updateLeadSchema,
} from "@/lib/validation";

describe("normalizeCanadianPhone", () => {
  it.each([
    ["4165550123", "+14165550123"],
    ["416-555-0123", "+14165550123"],
    ["(416) 555-0123", "+14165550123"],
    ["416.555.0123", "+14165550123"],
    ["416 555 0123", "+14165550123"],
    ["1 416 555 0123", "+14165550123"],
    ["1-416-555-0123", "+14165550123"],
    ["+1 (416) 555-0123", "+14165550123"],
    ["+14165550123", "+14165550123"],
    ["14165550123", "+14165550123"],
    ["  (905) 555-0199  ", "+19055550199"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(normalizeCanadianPhone(input)).toBe(expected);
  });

  it("maps different spellings of one number to the same value (dedupe relies on this)", () => {
    const forms = ["416-555-0123", "(416) 555 0123", "+1 416.555.0123", "14165550123"];
    expect(new Set(forms.map(normalizeCanadianPhone)).size).toBe(1);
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
    ["UK number", "+44 20 7946 0958"],
  ])("returns null for %s", (_label, input) => {
    expect(normalizeCanadianPhone(input)).toBeNull();
  });
});

describe("createLeadSchema", () => {
  const valid = { name: "Jane Doe", phone: "416-555-0123", source: "website" };
  const errorFields = (input: unknown) => {
    const result = createLeadSchema.safeParse(input);
    if (result.success) return [];
    return result.error.issues.map((i) => String(i.path[0]));
  };

  it("accepts a minimal valid lead", () => {
    expect(createLeadSchema.safeParse(valid).success).toBe(true);
  });

  it("accepts all optional fields", () => {
    expect(
      createLeadSchema.safeParse({
        ...valid,
        email: "jane@example.com",
        budget: 500000,
        looking_for: "3 bed detached in Brampton",
      }).success,
    ).toBe(true);
  });

  it.each(["website", "instagram", "facebook", "phone", "referral"])(
    "accepts source %s",
    (source) => {
      expect(createLeadSchema.safeParse({ ...valid, source }).success).toBe(true);
    },
  );

  it("trims the name and lowercases/trims the email", () => {
    const parsed = createLeadSchema.parse({
      ...valid,
      name: "  Jane Doe  ",
      email: "  Jane@Example.COM ",
    });
    expect(parsed.name).toBe("Jane Doe");
    expect(parsed.email).toBe("jane@example.com");
  });

  it("treats empty and null optional fields as absent", () => {
    const parsed = createLeadSchema.safeParse({
      ...valid,
      email: "",
      budget: null,
      looking_for: null,
    });
    expect(parsed.success).toBe(true);
  });

  it.each([
    ["missing name", { ...valid, name: undefined }, "name"],
    ["blank name", { ...valid, name: "   " }, "name"],
    ["name too long", { ...valid, name: "a".repeat(201) }, "name"],
    ["missing phone", { ...valid, phone: undefined }, "phone"],
    ["blank phone", { ...valid, phone: " " }, "phone"],
    ["missing source", { ...valid, source: undefined }, "source"],
    ["unknown source", { ...valid, source: "tiktok" }, "source"],
    ["source wrong case", { ...valid, source: "Website" }, "source"],
    ["invalid email", { ...valid, email: "not-an-email" }, "email"],
    ["negative budget", { ...valid, budget: -1 }, "budget"],
    ["budget as string", { ...valid, budget: "500000" }, "budget"],
    ["budget NaN-ish (Infinity)", { ...valid, budget: Infinity }, "budget"],
    ["absurd budget", { ...valid, budget: 1e15 }, "budget"],
    ["looking_for too long", { ...valid, looking_for: "x".repeat(501) }, "looking_for"],
    ["phone as number", { ...valid, phone: 4165550123 }, "phone"],
  ])("rejects %s", (_label, input, field) => {
    expect(errorFields(input)).toContain(field);
  });

  it("rejects non-object bodies", () => {
    for (const input of [null, "text", 42, []]) {
      expect(createLeadSchema.safeParse(input).success).toBe(false);
    }
  });

  it("accepts a budget of exactly 0", () => {
    expect(createLeadSchema.safeParse({ ...valid, budget: 0 }).success).toBe(true);
  });

  it("strips fields the client must not control (status, id, timestamps)", () => {
    const parsed = createLeadSchema.parse({
      ...valid,
      status: "closed_won",
      id: "x",
      created_at: "2020-01-01",
    });
    expect(parsed).not.toHaveProperty("status");
    expect(parsed).not.toHaveProperty("id");
    expect(parsed).not.toHaveProperty("created_at");
  });
});

describe("updateLeadSchema", () => {
  it("accepts status only, note only, or both", () => {
    expect(updateLeadSchema.safeParse({ status: "contacted" }).success).toBe(true);
    expect(updateLeadSchema.safeParse({ note: "Called, no answer" }).success).toBe(true);
    expect(updateLeadSchema.safeParse({ status: "qualified", note: "Pre-approved" }).success).toBe(true);
  });

  it("requires at least one of status or note", () => {
    expect(updateLeadSchema.safeParse({}).success).toBe(false);
  });

  it.each([
    ["unknown status", { status: "won" }],
    ["empty note", { note: "" }],
    ["whitespace note", { note: "   " }],
    ["note too long", { note: "x".repeat(2001) }],
    ["non-string note", { note: 5 }],
  ])("rejects %s", (_label, input) => {
    expect(updateLeadSchema.safeParse(input).success).toBe(false);
  });

  it("trims notes", () => {
    expect(updateLeadSchema.parse({ note: "  hi  " }).note).toBe("hi");
  });
});

describe("allowedTransitions", () => {
  it("defines a rule for every status", () => {
    expect(Object.keys(allowedTransitions).sort()).toEqual([...leadStatuses].sort());
  });

  it("treats closed_won and closed_lost as terminal", () => {
    expect(allowedTransitions.closed_won).toEqual([]);
    expect(allowedTransitions.closed_lost).toEqual([]);
  });

  it("never allows going back to new", () => {
    for (const targets of Object.values(allowedTransitions)) {
      expect(targets).not.toContain("new");
    }
  });
});

describe("isUuid", () => {
  it("accepts UUIDs and rejects everything else", () => {
    expect(isUuid("3f2b8c1e-9a4d-4e6b-8f10-2c7d5a9b1e44")).toBe(true);
    for (const bad of ["1", "", "abc", "3f2b8c1e-9a4d-4e6b-8f10-2c7d5a9b1e4", "1; DROP TABLE leads"]) {
      expect(isUuid(bad)).toBe(false);
    }
  });
});
