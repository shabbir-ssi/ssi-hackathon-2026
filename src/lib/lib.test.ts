import { describe, expect, it } from "vitest";
import { env } from "./env";
import { AppError, BudgetError, ConfigError, errorBody, errorResponse, MissingColumnsError } from "./errors";
import { formatBytes, formatDuration, formatNumber, formatPercent, formatUsd } from "./format";
import { canonicalJson, sha256Hex, stableHash } from "./ids";

describe("errors", () => {
  it("maps each error to its code and status", () => {
    const error = new BudgetError();
    expect(error.status).toBe(402);
    expect(errorBody(error)).toEqual({ error: { code: "budget_exhausted", message: error.message } });
  });

  it("never leaks the message of an unknown error", async () => {
    const response = errorResponse(new Error("db password is hunter2"));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("hunter2");
  });

  it("names missing columns", () => {
    const error = new MissingColumnsError(["debit", "credit"]);
    expect(error).toBeInstanceOf(AppError);
    expect(error.message).toContain("debit, credit");
    expect(error.status).toBe(422);
  });
});

describe("env", () => {
  it("returns a valid group", () => {
    expect(env("cron", { CRON_SECRET: "a".repeat(16) })).toEqual({ CRON_SECRET: "a".repeat(16) });
  });

  it("fails fast with names only, never values", () => {
    const attempt = () => env("ai", { LITELLM_BASE_URL: "not-a-url", LITELLM_API_KEY: "short-secret" });
    expect(attempt).toThrow(ConfigError);
    expect(attempt).toThrow(/LITELLM_BASE_URL/);
    expect(attempt).not.toThrow(/short-secret|not-a-url/);
  });

  it("defaults System 1 to on with the pinned Jev model, and treats empty values as unset", () => {
    expect(env("system1", {})).toEqual({ SYSTEM1_MODE: "on", JEV_MODEL: "jev-1.14.0" });
    expect(env("system1", { TYPESAFE_API_KEY: "", SYSTEM1_MODE: "", JEV_MODEL: "" })).toEqual({
      SYSTEM1_MODE: "on",
      JEV_MODEL: "jev-1.14.0",
    });
    expect(env("system1", { TYPESAFE_API_KEY: "ts-key", SYSTEM1_MODE: "off" })).toMatchObject({
      TYPESAFE_API_KEY: "ts-key",
      SYSTEM1_MODE: "off",
    });
  });

  it("refuses a Jev alias and an unknown System 1 mode", () => {
    expect(() => env("system1", { JEV_MODEL: "jev-latest" })).toThrow(/JEV_MODEL/);
    expect(() => env("system1", { SYSTEM1_MODE: "maybe" })).toThrow(/SYSTEM1_MODE/);
  });
});

describe("ids", () => {
  it("hashes like sha256", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("serialises objects with sorted keys", async () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
    expect(await stableHash({ x: 1, y: 2 })).toBe(await stableHash({ y: 2, x: 1 }));
  });
});

describe("format", () => {
  it("formats numbers for display", () => {
    expect(formatNumber(1234.567)).toBe("1,234.57");
    expect(formatNumber(Number.NaN)).toBe("—");
    expect(formatPercent(0.184)).toBe("18.4%");
    expect(formatUsd(0.0737)).toBe("$0.0737");
    expect(formatUsd(21)).toBe("$21.00");
    expect(formatDuration(450)).toBe("450 ms");
    expect(formatDuration(74_000)).toBe("1 min 14 s");
    expect(formatBytes(2_570_000)).toBe("2.45 MB");
  });
});
