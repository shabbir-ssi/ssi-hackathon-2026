import { strict as assert } from "node:assert";
import { describe, expect, it } from "vitest";
import { parseFile } from "../parse/index";
import { classifyColumn, ibanValid, luhnValid, maskValue } from "./mask";

const csv = [
  "Employee Name,Email,Phone,Card,IBAN,Ethnicity,Salary",
  "Sara Khan,sara@example.com,+44 20 7946 0958,4111 1111 1111 1111,GB82 WEST 1234 5698 7654 32,A,50000",
  "Ali Raza,ali@example.org,+92 300 1234567,5500 0000 0000 0004,DE89 3704 0044 0532 0130 00,B,61000",
].join("\n");

describe("masking (T-24, engine part)", () => {
  it("validates cards by Luhn and IBANs by mod 97", () => {
    expect(luhnValid("4111111111111111")).toBe(true);
    expect(luhnValid("4111111111111112")).toBe(false);
    expect(ibanValid("GB82 WEST 1234 5698 7654 32")).toBe(true);
    expect(ibanValid("GB00 WEST 1234 5698 7654 32")).toBe(false);
  });

  it("flags names, emails, phones, cards and IBANs as masked and special-category columns", async () => {
    const [table] = (await parseFile(new TextEncoder().encode(csv), "hr.csv")).tables;
    assert.ok(table);
    const flags = Object.fromEntries(
      table.columns.map((c) => [c.header, [c.semantic, !!c.masked, !!c.specialCategory]]),
    );
    expect(flags).toEqual({
      "Employee Name": ["name", true, false],
      Email: ["email", true, false],
      Phone: ["phone", true, false],
      Card: ["card", true, false],
      IBAN: ["iban", true, false],
      Ethnicity: ["special", true, true],
      Salary: [undefined, false, false],
    });
  });

  it("masks values so no full identifier survives", () => {
    expect(maskValue("sara@example.com", "email")).toBe("s•••@•••.com");
    expect(maskValue("4111 1111 1111 1111", "card")).toBe("••••11");
    expect(maskValue("GB82 WEST 1234 5698 7654 32", "iban")).toBe("GB••••32");
    expect(maskValue("Sara Khan", "name")).toBe("S•••");
    expect(maskValue("A", "special")).toBe("•••");
    expect(maskValue(null, "email")).toBeNull();
  });

  it("treats snake_case and kebab-case headers as special-category too", () => {
    const special = (header: string) =>
      classifyColumn({ id: header, header, physical: "string" }, []).specialCategory === true;
    expect(["health_condition", "ethnic-group", "Medical notes", "union_member"].map(special)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(["reunion_date", "healthcare_cost_centre", "racetrack"].map(special)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("masks people's names, never the names of businesses or things", () => {
    const masked = (header: string) =>
      classifyColumn({ id: header, header, physical: "string" }, ["Fenwick Trading"]).masked === true;
    const people = ["full_name", "Employee Name", "first_name", "Last Name", "surname", "First", "contact"];
    expect(people.map(masked)).toEqual(people.map(() => true));
    const things = [
      "customer",
      "customer_name",
      "account_name",
      "Product Name",
      "promoted_last_year",
      "first_seen",
    ];
    expect(things.map(masked)).toEqual(things.map(() => false));
  });

  it("masks a customer name column only when its values are people's names", () => {
    const column = { id: "c", header: "customer_name", physical: "string" as const };
    expect(classifyColumn(column, ["Ana Ortiz", "Ben Cho", "Cara Diaz"]).masked).toBe(true);
    expect(classifyColumn(column, ["Fenwick Trading", "Acme Ltd", "Northwind"]).masked).toBeUndefined();
  });

  it("never mistakes dates for phone numbers", () => {
    const dates = ["2026-01-05", "2026-02-03", "2026-03-02"];
    expect(classifyColumn({ id: "d", header: "order_date", physical: "date" }, dates).masked).toBeUndefined();
    expect(classifyColumn({ id: "d", header: "when", physical: "string" }, dates).masked).toBeUndefined();
    expect(
      classifyColumn({ id: "p", header: "tel", physical: "string" }, ["+44 20 7946 0958", "020 7946 0959"])
        .semantic,
    ).toBe("phone");
  });
});
