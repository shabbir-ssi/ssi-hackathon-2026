import { describe, expect, it } from "vitest";
import { routeLabel, verdictLabel } from "./verdict";

describe("verdictLabel", () => {
  it("names the key a one-path answer came from", () => {
    expect(verdictLabel({ verifiedBy: "one_path", path: "sql", interpretation: {} })).toBe(
      "Verified by one path (SQL query)",
    );
    expect(verdictLabel({ verifiedBy: "one_path", path: "plan", interpretation: {} })).toBe(
      "Verified by one path (metric plan)",
    );
  });

  it("infers the path for answers cached before it was recorded", () => {
    const sql = {
      verifiedBy: "one_path" as const,
      interpretation: { method: "SQL only: no catalogue metric" },
    };
    expect(verdictLabel(sql)).toBe("Verified by one path (SQL query)");
    expect(verdictLabel({ verifiedBy: "one_path", interpretation: { measure: "revenue" } })).toBe(
      "Verified by one path (metric plan)",
    );
  });

  it("adds nothing to the other verdicts", () => {
    expect(verdictLabel({ verifiedBy: "two_keys", interpretation: {} })).toBe("Verified by two keys");
    expect(verdictLabel({ verifiedBy: "refused", interpretation: {} })).toBe("Refused");
  });
});

describe("route chip (step 7)", () => {
  const judged = (answer: string, band: "act" | "review" | "hand_off", source: "jev" | "claude") => ({
    route: [
      {
        job: "route" as const,
        subject: "question",
        answer,
        probability: 0.9,
        band,
        source,
        model: "m",
        ms: 1,
      },
    ],
  });

  it("says where the router sent the question and who answered", () => {
    expect(routeLabel(judged("go", "act", "claude"))).toBe(
      "Router: go, straight to the two keys · by Claude",
    );
    expect(routeLabel(judged("no_go", "act", "jev"))).toBe(
      "Router: no go, checked by the question guard · by Jev",
    );
    expect(routeLabel(judged("go", "hand_off", "claude"))).toBe(
      "Router: unsure, checked by the question guard · by Claude",
    );
    expect(routeLabel({})).toBeNull();
  });
});
