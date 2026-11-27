import { z } from "zod";
import { isEmpty } from "../dataset/infer";
import { locate } from "../dataset/locate";
import { checkRule, ruleSchema } from "../detectors/rules";
import { VALID } from "../profile/column";
import { duplicateRowIndices, recordAgeDays } from "../profile/fact-sheet";
import { column, columnArg, columnsOf, findTable, hitAt, tableArg } from "./table";
import { output, type Tool } from "./types";

/**
 * Quality dimensions (spec §5.9.1). Accuracy is deliberately absent: it needs a trusted reference source,
 * so the fact sheet states it as a limit instead of guessing.
 */

const completenessArgs = tableArg.extend({ min: z.number().min(0).max(1).optional() });

export const completeness: Tool<z.infer<typeof completenessArgs>> = {
  name: "completeness",
  family: "quality",
  rule: "non-empty ÷ rows per column; flagged below 95% (or the pack's minimum)",
  args: completenessArgs,
  run(dataset, { table, min = 0.95 }) {
    const t = findTable(dataset, table);
    const shares = columnsOf(t).map((ref) => ({
      ref,
      share: t.rows === 0 ? 1 : ref.values.filter((v) => !isEmpty(v)).length / t.rows,
    }));
    const hits = shares
      .filter((s) => s.share < min)
      .map(({ ref, share }) => ({
        table,
        where: `${table}.${ref.column.header}`,
        column: ref.column.id,
        detail: `${Math.round(share * 1000) / 10}% filled (minimum ${min * 100}%)`,
      }));
    return output(hits, Object.fromEntries(shares.map((s) => [s.ref.column.id, s.share])));
  },
};

export const validity: Tool<z.infer<typeof columnArg>> = {
  name: "validity",
  family: "quality",
  rule: "share of non-empty values that parse as the column's type; each failing value is listed",
  args: columnArg,
  run(dataset, args) {
    const ref = column(dataset, args);
    const valid = VALID[ref.column.physical];
    const present = ref.values.filter((v) => !isEmpty(v)).length;
    const hits = ref.values.flatMap((v, r) =>
      !isEmpty(v) && !valid(v) ? [hitAt(ref, r, `"${String(v)}" is not a valid ${ref.column.physical}`)] : [],
    );
    return output(hits, { validity: present === 0 ? 1 : (present - hits.length) / present });
  },
};

export const uniqueness: Tool<z.infer<typeof tableArg>> = {
  name: "uniqueness",
  family: "quality",
  rule: "rows identical to an earlier row in every column",
  args: tableArg,
  run(dataset, { table }) {
    const t = findTable(dataset, table);
    const hits = duplicateRowIndices(t).map((r) => ({
      table,
      where: locate(t, r, 0),
      row: r,
      detail: "duplicate of an earlier row",
    }));
    return output(hits, { rows: t.rows });
  },
};

const consistencyArgs = tableArg.extend({ rules: z.array(ruleSchema).min(1).max(20) });

export const consistency: Tool<z.infer<typeof consistencyArgs>> = {
  name: "consistency",
  family: "quality",
  rule: "every cross-field rule of the pack, counted together",
  args: consistencyArgs,
  run(dataset, { table, rules }) {
    const t = findTable(dataset, table);
    const perRule = rules.map((rule) => ({ rule, hits: checkRule(t, rule) }));
    return output(
      perRule.flatMap((p) => p.hits),
      Object.fromEntries(perRule.map((p, i) => [`rule_${i + 1}_${p.rule.kind}`, p.hits.length])),
    );
  },
};

const currencyArgs = columnArg.extend({
  asOf: z.iso.date(),
  maxDays: z.int().min(1).max(3650).optional(),
});

export const currency: Tool<z.infer<typeof currencyArgs>> = {
  name: "currency",
  family: "quality",
  rule: "age of the latest record against the run date; flagged when older than 90 days (or the pack's limit)",
  args: currencyArgs,
  run(dataset, { asOf, maxDays = 90, ...args }) {
    const ref = column(dataset, args);
    const dates = ref.values.filter((v): v is string => typeof v === "string" && VALID.date(v)).sort();
    const latest = dates.at(-1)?.slice(0, 10) ?? null;
    const age = recordAgeDays(latest, asOf);
    const stale = age !== null && age > maxDays;
    const hits = stale
      ? [
          {
            table: args.table,
            where: `${args.table}.${ref.column.header}`,
            detail: `latest record ${latest} is ${age} days old`,
          },
        ]
      : [];
    return output(hits, { latest, ageDays: age });
  },
};
