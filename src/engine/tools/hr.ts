import { z } from "zod";
import type { Cell } from "../dataset/types";
import { mean, median } from "../stats/basic";
import { fisherExact } from "../stats/fisher";
import { findColumn, findTable, normalise, tableArg } from "./table";
import { notApplicable, output, type Tool } from "./types";

/**
 * HR tools (spec §5.9.5). Aggregates only: they never score, rank or reveal a person, and any group under
 * 5 people is hidden (ICO k-anonymity guidance) before anything is compared.
 */
export const MIN_GROUP = 5;
const FOUR_FIFTHS = 0.8;

const scalar = z.union([z.string(), z.number(), z.boolean()]);
const impactArgs = tableArg.extend({
  group: z.string().min(1),
  outcome: z.string().min(1),
  positive: scalar,
});

interface GroupRate {
  group: string;
  n: number;
  selected: number;
  rate: number;
}

function rates(groups: readonly Cell[], outcomes: readonly Cell[], positive: Cell): GroupRate[] {
  const tally = new Map<string, { n: number; selected: number }>();
  groups.forEach((g, r) => {
    if (g === null || outcomes[r] === null) return;
    const t = tally.get(String(g)) ?? { n: 0, selected: 0 };
    tally.set(String(g), { n: t.n + 1, selected: t.selected + (outcomes[r] === positive ? 1 : 0) });
  });
  return [...tally]
    .map(([group, t]) => ({ group, ...t, rate: t.selected / t.n }))
    .sort((a, b) => (a.group < b.group ? -1 : 1));
}

/** Impact ratio = group rate ÷ highest group's rate (29 CFR 1607.4(D)); < 0.80 is a screening flag. */
export const impactRatio: Tool<z.infer<typeof impactArgs>> = {
  name: "impact_ratio",
  family: "hr",
  rule: "group selection rate ÷ highest group's rate; < 0.80 flags (with Fisher's exact p and n); a screening flag for HR review, not a finding of discrimination",
  args: impactArgs,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    const all = rates(findColumn(t, args.group).values, findColumn(t, args.outcome).values, args.positive);
    const shown = all.filter((g) => g.n >= MIN_GROUP);
    const top = [...shown].sort((a, b) => b.rate - a.rate)[0];
    if (!top || shown.length < 2 || top.rate === 0)
      return notApplicable(`needs two groups of at least ${MIN_GROUP} people with selections`);
    const hits = shown.flatMap((g) => {
      const ratio = g.rate / top.rate;
      if (ratio >= FOUR_FIFTHS) return [];
      const p = fisherExact(g.selected, g.n - g.selected, top.selected, top.n - top.selected);
      return [
        {
          table: t.id,
          where: `${t.id}.${args.group} = ${g.group}`,
          detail: `impact ratio ${ratio.toFixed(4)} vs ${top.group} (n = ${g.n}, p = ${p.toPrecision(3)}); screening flag for HR review, not a finding of discrimination`,
        },
      ];
    });
    return output(hits, {
      ...Object.fromEntries(shown.map((g) => [`ratio_${g.group}`, g.rate / top.rate])),
      hiddenGroups: all.length - shown.length,
    });
  },
};

const gapArgs = tableArg.extend({
  gender: z.string().min(1),
  hourlyPay: z.string().min(1),
  bonus: z.string().min(1).optional(),
});
const MEN = new Set(["m", "male", "man", "men"]);
const WOMEN = new Set(["f", "female", "woman", "women"]);

/** Gap = (men − women) ÷ men × 100, the UK Gender Pay Gap regulations' formula. */
const gap = (men: number, women: number) => (men === 0 ? null : ((men - women) / men) * 100);

function quartiles(people: { pay: number; man: boolean }[]): Record<string, number> {
  const sorted = [...people].sort((a, b) => a.pay - b.pay);
  const size = sorted.length / 4;
  return Object.fromEntries(
    ["lower", "lower_middle", "upper_middle", "upper"].map((name, q) => {
      const band = sorted.slice(Math.round(q * size), Math.round((q + 1) * size));
      return [
        `quartile_${name}_women_pct`,
        band.length ? (band.filter((p) => !p.man).length / band.length) * 100 : 0,
      ];
    }),
  );
}

function bonusMeasures(men: number[], women: number[]): Record<string, number | null> {
  const paidMen = men.filter((b) => b > 0);
  const paidWomen = women.filter((b) => b > 0);
  return {
    mean_bonus_gap_pct: paidMen.length && paidWomen.length ? gap(mean(paidMen), mean(paidWomen)) : null,
    median_bonus_gap_pct: paidMen.length && paidWomen.length ? gap(median(paidMen), median(paidWomen)) : null,
    men_receiving_bonus_pct: men.length ? (paidMen.length / men.length) * 100 : null,
    women_receiving_bonus_pct: women.length ? (paidWomen.length / women.length) * 100 : null,
  };
}

export const payGap: Tool<z.infer<typeof gapArgs>> = {
  name: "pay_gap",
  family: "hr",
  rule: "UK gender pay gap: mean and median hourly gap, mean and median bonus gap, bonus proportions, pay quartiles; gap = (men − women) ÷ men × 100",
  args: gapArgs,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    const gender = findColumn(t, args.gender).values.map(normalise);
    const pay = findColumn(t, args.hourlyPay).values;
    const bonus = args.bonus ? findColumn(t, args.bonus).values : [];
    const people = gender.flatMap((g, r) => {
      const p = pay[r];
      if (typeof p !== "number" || (!MEN.has(g) && !WOMEN.has(g))) return [];
      return [{ pay: p, man: MEN.has(g), bonus: typeof bonus[r] === "number" ? Number(bonus[r]) : 0 }];
    });
    const men = people.filter((p) => p.man);
    const women = people.filter((p) => !p.man);
    if (men.length < MIN_GROUP || women.length < MIN_GROUP)
      return notApplicable(`needs at least ${MIN_GROUP} men and ${MIN_GROUP} women`);
    return output([], {
      mean_hourly_gap_pct: gap(mean(men.map((p) => p.pay)), mean(women.map((p) => p.pay))),
      median_hourly_gap_pct: gap(median(men.map((p) => p.pay)), median(women.map((p) => p.pay))),
      ...(args.bonus
        ? bonusMeasures(
            men.map((p) => p.bonus),
            women.map((p) => p.bonus),
          )
        : {}),
      ...quartiles(people),
      men: men.length,
      women: women.length,
    });
  },
};
