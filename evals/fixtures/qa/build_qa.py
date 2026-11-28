"""Builds the golden Q&A set (AC-11): questions with a recorded metric plan, a recorded SQL query and the
answer computed here with plain arithmetic, independent of the engine and of SQLite.
Run from the repo root:  python3 -I evals/fixtures/qa/build_qa.py
"""

import csv
import json
from pathlib import Path

ROOT = Path(__file__).parent
DOMAINS = ROOT.parent / "domains"


def rows_of(path):
    with open(path) as f:
        return list(csv.DictReader(f))


def num(v):
    return float(v) if v not in ("", None) else None


def plan(target, group_by=(), filters=(), order=None, limit=None, kind="cube", over=None):
    return {"kind": kind, "target": target, "groupBy": list(group_by), "filters": [{"dimension": d, "values": [v]} for d, v in filters],
            "order": order, "limit": limit, "over": over, "missing": []}


def build(dataset, table, cube, measures, dims, metric, file):
    data = rows_of(DOMAINS / dataset / file)
    cases = []

    def agg(rows, m):
        col, how = measures[m]
        if how == "count":
            return len([r for r in rows if r[col] != ""])
        return round(sum(num(r[col]) or 0 for r in rows), 6)

    def sql_agg(m):
        col, how = measures[m]
        return f'COUNT("{col}")' if how == "count" else f'SUM("{col}")'

    def grouped(rows, dim, m):
        out = {}
        for r in rows:
            out.setdefault(r[dims[dim]], []).append(r)
        return {k: agg(v, m) for k, v in out.items()}

    for m in measures:
        cases.append({"question": f"What is the total {m}?", "plan": plan(m), "sql": f"SELECT {sql_agg(m)} AS {m} FROM {table}", "expected": [{m: agg(data, m)}]})
        for d in dims:
            g = grouped(data, d, m)
            cases.append({"question": f"What is {m} by {d}?", "plan": plan(m, [d]), "sql": f'SELECT "{dims[d]}" AS {d}, {sql_agg(m)} AS {m} FROM {table} GROUP BY "{dims[d]}"',
                          "expected": [{d: k, m: v} for k, v in g.items()]})
            top = sorted(g.items(), key=lambda kv: (-kv[1], json.dumps({d: kv[0]})))[:3]
            cases.append({"question": f"Which 3 {d} values have the highest {m}?", "plan": plan(m, [d], order="desc", limit=3),
                          "sql": f'SELECT "{dims[d]}" AS {d}, {sql_agg(m)} AS {m} FROM {table} GROUP BY "{dims[d]}" ORDER BY {m} DESC, \"{dims[d]}\" ASC LIMIT 3',
                          "expected": [{d: k, m: v} for k, v in top]})
            for value in sorted(g)[:6]:
                subset = [r for r in data if r[dims[d]] == value]
                cases.append({"question": f"What is {m} for {d} {value}?", "plan": plan(m, filters=[(d, value)]),
                              "sql": f"SELECT {sql_agg(m)} AS {m} FROM {table} WHERE \"{dims[d]}\" = '{value}'", "expected": [{m: agg(subset, m)}]})
    name, num_m, den_m = metric
    cases.append({"question": f"What is the {name.replace('_', ' ')} overall?", "plan": plan(name),
                  "sql": f"SELECT 1.0 * {sql_agg(num_m)} / {sql_agg(den_m)} AS {name} FROM {table}", "expected": [{name: round(agg(data, num_m) / agg(data, den_m), 9)}]})
    for d in dims:
        g_num, g_den = grouped(data, d, num_m), grouped(data, d, den_m)
        cases.append({"question": f"What is the {name.replace('_', ' ')} by {d}?", "plan": plan(name, [d]),
                      "sql": f'SELECT "{dims[d]}" AS {d}, 1.0 * {sql_agg(num_m)} / {sql_agg(den_m)} AS {name} FROM {table} GROUP BY "{dims[d]}"',
                      "expected": [{d: k, name: round(g_num[k] / g_den[k], 9)} for k in g_num]})
    return {"dataset": dataset, "file": file, "table": table, "cube": cube, "cases": cases}


LEDGER_CUBE = {
    "table": "journal", "grain": "entry, account", "factType": "transaction",
    "dimensions": [{"name": "account", "column": "account"}, {"name": "user", "column": "posted_by"}],
    "measures": [{"name": "debits", "column": "debit", "agg": "sum", "additivity": "additive"},
                 {"name": "credits", "column": "credit", "agg": "sum", "additivity": "additive"},
                 {"name": "lines", "column": "entry", "agg": "count", "additivity": "additive"}],
    "metrics": [{"name": "avg_debit", "formula": "debits / lines", "parts": ["debits", "lines"]}],
    "groupingSets": [[], ["account"], ["user"]],
}
ORDERS_CUBE = {
    "table": "orders", "grain": "order_no, quantity", "factType": "transaction",
    "dimensions": [{"name": "customer", "column": "customer"}],
    "measures": [{"name": "revenue", "column": "revenue", "agg": "sum", "additivity": "additive"},
                 {"name": "units", "column": "quantity", "agg": "sum", "additivity": "additive"},
                 {"name": "lines", "column": "order_no", "agg": "count", "additivity": "additive"}],
    "metrics": [{"name": "avg_line", "formula": "revenue / lines", "parts": ["revenue", "lines"]}],
    "groupingSets": [[], ["customer"]],
}

sets = [
    build("ledger", "journal", LEDGER_CUBE, {"debits": ("debit", "sum"), "credits": ("credit", "sum"), "lines": ("entry", "count")},
          {"account": "account", "user": "posted_by"}, ("avg_debit", "debits", "lines"), "journal.csv"),
    build("sales-orders", "orders", ORDERS_CUBE, {"revenue": ("revenue", "sum"), "units": ("quantity", "sum"), "lines": ("order_no", "count")},
          {"customer": "customer"}, ("avg_line", "revenue", "lines"), "orders.csv"),
]
(ROOT / "golden.json").write_text(json.dumps(sets, indent=1) + "\n")
print(sum(len(s["cases"]) for s in sets), "golden questions written")
