"""Builds the labelled domain-pack fixtures (AC-7) and their expected answers.

Expected values are computed here with plain arithmetic, written from each metric's formula in
spec §5.9.4, never by calling the engine, so the eval compares two independent computations.
Run from the repo root:  python3 -I evals/fixtures/domains/build_fixtures.py
"""

import csv
import json
import math
from datetime import date, timedelta
from pathlib import Path
from statistics import mean, median

ROOT = Path(__file__).parent
D = date.fromisoformat


def write(pack, table, headers, rows, expected):
    folder = ROOT / pack
    folder.mkdir(exist_ok=True)
    with open(folder / f"{table}.csv", "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(headers)
        w.writerows(["" if v is None else v for v in row] for row in rows)
    expected = {"table": table, **expected}
    (folder / "expected.json").write_text(json.dumps(expected, indent=2) + "\n")


def days(a, b):
    return (D(b) - D(a)).days


def js_round(x):
    return math.floor(x + 0.5)


# ---------------------------------------------------------------- ledger
def ledger():
    rows = []
    amounts = []
    for k in range(330):
        amount = (k % 9 + 1) * 10 ** (k % 3 + 1) + 7
        amounts.append(amount)
        day = f"2026-03-{1 + k % 25:02d}"
        user = "alice" if k % 2 == 0 else "bob"
        rows.append([f"E{k:04d}", "Cash", day, amount, 0, user, "2026-03-31"])
        rows.append([f"E{k:04d}", "Revenue", day, 0, amount, user, "2026-03-31"])
    rows += [
        ["E0330", "Rent", "2026-03-10", 1200, 0, "alice", "2026-03-31"],  # 660 unbalanced entry, rare account
        ["E0330", "Cash", "2026-03-10", 0, 1000, "alice", "2026-03-31"],
        ["E0331", "Suspense", "2026-03-30", 3000, 0, "zed", "2026-03-31"],  # 662 rare account/user, round, period end
        ["E0331", "Cash", "2026-03-30", 0, 3000, "zed", "2026-03-31"],
        ["E0332", "Cash", "2026-04-02", 75, 0, "alice", "2026-03-31"],  # 664 posted after close
        ["E0332", "Revenue", "2026-04-02", 0, 75, "alice", "2026-03-31"],
    ]
    debits = sum(amounts) + 1200 + 3000 + 75
    credits = sum(amounts) + 1000 + 3000 + 75
    write("ledger", "journal", ["entry", "account", "posting_date", "debit", "credit", "posted_by", "close_date"], rows, {
        "asOf": "2026-04-30",
        "checks": {
            "Debits equal credits in every journal entry": {"rows": [660]},
            "Trial balance nets to zero": {"rows": [0]},
            "Period-end entries (last 3 days of a month)": {"rows": [662, 663]},
            "Post-closing entries": {"rows": [664, 665]},
            "Unusual accounts (under 1% of lines)": {"rows": [660, 662]},
            "Unusual users (under 1% of lines)": {"rows": [662, 663]},
            "Round amounts (multiples of 1,000)": {"rows": [662]},
            "First-digit (Benford) screen — common practice, not proof": {"fires": True},
        },
        "metrics": {
            "total_debits": debits,
            "total_credits": credits,
            "net_balance": round(debits - credits, 2),
            "entries": 333,
            "accounts": 4,
        },
    })


# ---------------------------------------------------------------- payables
VENDORS = ["Northwind Traders", "Contoso Ltd", "Fabrikam Inc", "Litware Office", "Tailspin Freight", "Adatum Corp"]


def payables():
    rows = []
    for k in range(330):
        invoiced = date(2026, 1, 1) + timedelta(days=k % 150)
        paid = invoiced + timedelta(days=10 + k % 20)
        rows.append([
            f"INV-{1000 + k}", VENDORS[k % 6], invoiced.isoformat(), (k % 9 + 1) * 10 ** (k % 3 + 1) + 0.5,
            paid.isoformat(), ["Office", "Travel", "Software"][k % 3],
            f"PO-{k}" if k % 4 else None, f"GR-{k}" if k % 5 else None,
        ])
    dup = list(rows[3])
    dup[0] = "inv-1003"
    dup[2] = (D(rows[3][2]) + timedelta(days=5)).isoformat()
    dup[4] = (D(dup[2]) + timedelta(days=10)).isoformat()
    rows.append(dup)  # 330: same invoice, vendor and amount 5 days later
    rows.append(["INV-2000", "CONTOSO LIMITED", "2026-02-01", 512.5, "2026-02-20", "Office", "PO-X", "GR-X"])  # 331
    spend = {}
    for r in rows:
        spend[r[1]] = spend.get(r[1], 0) + r[3]
    matched = sum(1 for r in rows if r[6] and r[7])
    write("payables", "invoices", ["invoice_no", "vendor", "invoice_date", "amount", "paid_date", "category", "po_number", "receipt_no"], rows, {
        "asOf": "2026-06-30",
        "checks": {
            "Duplicate payments (same invoice, vendor and amount within 30 days)": {"rows": [330]},
            "Duplicate vendors (one supplier spelt several ways)": {"rows": [331]},
            "First-digit (Benford) screen — common practice, not proof": {"fires": True},
        },
        "metrics": {
            "total_spend": sum(r[3] for r in rows),
            "invoices": len({r[0] for r in rows}),
            "vendors": len({r[1] for r in rows}),
            "days_to_pay": mean(days(r[2], r[4]) for r in rows),
            "three_way_match_pct": matched / len(rows) * 100,
            "spend_by_vendor": spend,
        },
    })


# ---------------------------------------------------------------- receivables
def receivables():
    as_of = "2026-06-30"
    rows = [
        ["A-1", "Acme", "2026-01-10", "2026-02-09", 1000, 0, "2025-01-01", 10],
        ["A-2", "Acme", "2026-02-15", "2026-03-17", 800, 800, "2025-01-01", 12],
        ["A-3", "Beta", "2026-03-01", "2026-03-31", 1200, 600, "2025-06-01", 9],
        ["A-4", "Beta", "2026-04-10", "2026-05-10", 500, 500, "2025-06-01", 11],
        ["A-5", "Gamma", "2026-05-05", "2026-06-04", 700, 700, "2026-05-20", 10],  # 4 before customer existed
        ["A-6", "Gamma", "2026-05-25", "2026-06-24", 300, 300, "2026-05-20", 13],
        ["A-7", "Delta", "2026-06-01", "2026-07-01", 0, 0, "2024-01-01", 8],  # 6 zero invoice
        ["A-8", "Delta", "2026-06-10", "2026-07-10", 450, 450, "2024-01-01", 12],
        ["A-9", "Echo", "2026-06-15", "2026-07-15", 900, 900, "2023-03-03", 10],
        ["A-10", "Echo", "2026-01-20", "2026-02-19", 650, 650, "2023-03-03", 11],
        ["A-11", "Fox", "2026-03-20", "2026-04-19", 400, 0, "2022-02-02", 900],  # 10 credit-note spike
        ["A-12", "Fox", "2026-06-20", "2026-07-20", 350, 350, "2022-02-02", 9],
    ]
    late = [days(r[3], as_of) for r in rows]
    buckets = {"0-30": 0, "31-60": 0, "61-90": 0, "90+": 0}
    for r, d in zip(rows, late):
        key = "0-30" if d <= 30 else "31-60" if d <= 60 else "61-90" if d <= 90 else "90+"
        buckets[key] += r[5]
    open_ar = sum(r[5] for r in rows)
    span = days(min(r[2] for r in rows), max(r[2] for r in rows)) + 1
    write("receivables", "ar", ["invoice_no", "customer", "invoice_date", "due_date", "amount", "balance", "customer_since", "credit_note"], rows, {
        "asOf": as_of,
        "checks": {
            "Invoice dated before the customer existed": {"rows": [4]},
            "Negative or zero invoices": {"rows": [6]},
            "Credit-note spikes": {"rows": [10]},
        },
        "metrics": {
            "aging": buckets,
            "dso": open_ar / sum(r[4] for r in rows) * span,
            "overdue_pct": sum(r[5] for r, d in zip(rows, late) if d > 0) / open_ar * 100,
        },
    })


# ---------------------------------------------------------------- sales orders
def sales_orders():
    rows = [
        ["SO-1", "C1", "2025-05-05", 2, 50, 100, 0.05],
        ["SO-2", "C2", "2025-05-12", 1, 60, 60, 0.04],
        ["SO-3", "C3", "2026-04-06", 3, 55, 165, 0.06],
        ["SO-4", "C4", "2026-04-07", 4, 52, 208, 0.03],
        ["SO-5", "C5", "2026-04-08", 2, 58, 116, 0.07],
        ["SO-6", "C6", "2026-04-09", -1, 50, -50, 0.05],  # 5 negative quantity
        ["SO-7", "C7", "2026-05-04", 5, 51, 255, 0.04],
        ["SO-8", "C8", "2026-05-05", 1, 9999, 9999, 0.06],  # 7 price outlier
        ["SO-9", "C9", "2026-05-06", 2, 54, 108, 0.90],  # 8 discount outlier
        ["SO-10", "C10", "2026-05-09", 3, 53, 159, 0.03],  # 9 Saturday
        ["SO-11", "C11", "2026-05-11", 2, 56, 112, 0.07],
        ["SO-12", "C12", "2026-05-12", 1, 57, 57, 0.05],
        ["SO-12", "C12", "2026-05-12", 2, 57, 114, 0.06],
        ["SO-13", "C1", "2026-05-13", 3, 50, 150, 0.04],
    ]
    assert D("2026-05-09").weekday() == 5 and all(D(r[2]).weekday() < 5 for i, r in enumerate(rows) if i != 9)
    revenue = sum(r[5] for r in rows)
    month = lambda m: sum(r[5] for r in rows if r[2].startswith(m))
    by_customer = {}
    for r in rows:
        by_customer[r[1]] = by_customer.get(r[1], 0) + r[5]
    top10 = sum(sorted(by_customer.values(), reverse=True)[:10])
    orders = len({r[0] for r in rows})
    write("sales-orders", "orders", ["order_no", "customer", "order_date", "quantity", "unit_price", "revenue", "discount"], rows, {
        "asOf": "2026-06-30",
        "checks": {
            "Negative quantities": {"rows": [5]},
            "Price outliers": {"rows": [7]},
            "Discount outliers": {"rows": [8]},
            "Orders outside trading days (weekends)": {"rows": [9]},
        },
        "metrics": {
            "revenue": revenue,
            "units": sum(r[3] for r in rows),
            "orders": orders,
            "aov": revenue / orders,
            "mom_growth": (month("2026-05") - month("2026-04")) / month("2026-04") * 100,
            "yoy_growth": (month("2026-05") - month("2025-05")) / month("2025-05") * 100,
            "top10_customer_share": top10 / revenue * 100,
        },
    })


# ---------------------------------------------------------------- sales pipeline
def sales_pipeline():
    rows = [
        ["OP1", "Closed Won", 1000, "2026-01-01", "2026-02-01", "ann"],
        ["OP2", "Closed Lost", 500, "2026-01-05", "2026-01-25", "ann"],
        ["OP3", "Closed Won", 2000, "2026-01-10", "2026-03-11", "bo"],
        ["OP4", "Proposal", 1500, "2026-02-01", None, "bo"],
        ["OP5", "Negotiation", 2500, "2026-02-10", None, "cy"],
        ["OP6", "Closed Lost", 700, "2026-02-15", "2026-03-01", "cy"],
        ["OP7", "Closed Won", 1200, "2026-03-01", None, "cy"],  # 6 closed without a close date
        ["OP8", "Closed Won", 800, "2026-03-10", "2026-03-05", "ann"],  # 7 closed before it was created
        ["OP9", "Qualification", 300, "2026-03-20", None, "ann"],
        ["OP10", "Closed Lost", 400, "2026-04-01", "2026-04-21", "bo"],
    ]
    won = [r for r in rows if "Won" in r[1]]
    lost = [r for r in rows if "Lost" in r[1]]
    cycle = [days(r[3], r[4]) for r in won + lost if r[4]]
    stages = {}
    for r in rows:
        stages[r[1]] = stages.get(r[1], 0) + 1
    write("sales-pipeline", "pipeline", ["opportunity_id", "stage", "amount", "created_date", "close_date", "owner"], rows, {
        "asOf": "2026-06-30",
        "checks": {"Stage dates out of order": {"rows": [7]}, "Closed without a close date": {"rows": [6]}},
        "metrics": {
            "win_rate": len(won) / (len(won) + len(lost)) * 100,
            "cycle_days": mean(cycle),
            "open_pipeline": sum(r[2] for r in rows if r not in won + lost),
            "pipeline_by_stage": stages,
        },
    })


# ---------------------------------------------------------------- HR
def hr():
    as_of = "2026-06-30"
    rows = [
        ["E01", "Sales", "M", "2020-01-15", None, None, "E02", 30, 1000, "Yes"],  # 0 reporting loop E01 <-> E02
        ["E02", "Sales", "F", "2019-03-01", None, None, "E01", 28, 800, "Yes"],  # 1
        ["E03", "Sales", "M", "2021-06-01", None, None, "E01", 25, 500, "Yes"],
        ["E04", "Ops", "F", "2022-02-01", None, None, "E01", 22, 0, "No"],
        ["E05", "Ops", "M", "2018-09-10", None, None, "E01", 35, 1500, "Yes"],
        ["E06", "Ops", "F", "2023-01-09", None, None, "E05", 20, 0, "No"],
        ["E07", "Sales", "M", "2024-04-01", "2025-12-31", "Voluntary", "E01", 24, 0, "No"],
        ["E08", "Ops", "F", "2021-11-15", "2026-03-31", "Involuntary", "E05", 21, 0, "No"],
        ["E09", "Sales", "F", "2025-08-01", None, None, "E01", 23, 300, "No"],
        ["E10", "Ops", "M", "2017-05-20", None, None, "E05", 40, 2000, "Yes"],
        ["E11", "Sales", "F", "2020-10-10", None, None, "E01", 26, 600, "Yes"],
        ["E12", "Ops", "M", "2025-01-06", "2025-06-15", "Voluntary", "E05", 22, 0, "No"],
        ["E13", "Sales", "F", "2026-02-01", "2026-01-15", "Voluntary", "E01", 21, 0, "No"],  # 12 left before joining
        ["E10", "Ops", "M", "2017-05-20", None, None, "E05", 40, 2000, "Yes"],  # 13 duplicate ID
    ]

    def active(on):
        return [r for r in rows if r[3] <= on and (r[4] is None or r[4] > on)]

    y, m = 2026, 6
    ends = []
    for i in range(12):
        mm = m - 12 + i + 1  # months Jul 2025 .. Jun 2026
        yy, mm = (y - 1, mm + 12) if mm <= 0 else (y, mm)
        nxt = date(yy + (mm == 12), mm % 12 + 1, 1)
        ends.append(min((nxt - timedelta(days=1)).isoformat(), as_of))
    avg = mean(len(active(e)) for e in ends)
    window = [r for r in rows if r[4] and "2025-06-30" < r[4] <= as_of]
    vol = [r for r in window if r[5].startswith("Voluntary")]
    invol = [r for r in window if "Involuntary" in r[5]]
    now = active(as_of)
    men = [r for r in rows if r[2] == "M"]
    women = [r for r in rows if r[2] == "F"]
    gap = lambda a, b: (a - b) / a * 100
    paid_m = [r[8] for r in men if r[8] > 0]
    paid_w = [r[8] for r in women if r[8] > 0]
    people = sorted(rows, key=lambda r: r[7])  # stable, like Array.prototype.sort
    size = len(people) / 4
    quartiles = {}
    for q, name in enumerate(["lower", "lower_middle", "upper_middle", "upper"]):
        band = people[js_round(q * size):js_round((q + 1) * size)]
        quartiles[f"quartile_{name}_women_pct"] = sum(1 for r in band if r[2] == "F") / len(band) * 100
    rate_m = sum(1 for r in men if r[9] == "Yes") / len(men)
    rate_w = sum(1 for r in women if r[9] == "Yes") / len(women)
    write("hr", "employees", ["employee_id", "department", "gender", "hire_date", "termination_date", "exit_type", "manager_id", "hourly_pay", "bonus", "promoted"], rows, {
        "asOf": as_of,
        "checks": {
            "Duplicate employee IDs": {"rows": [13]},
            "Left before joining": {"rows": [12]},
            "Reporting loops": {"rows": [0, 1]},
            "Selection-rate impact ratio (four-fifths screening)": {"fires": True, "measures": {"ratio_F": rate_w / rate_m, "ratio_M": 1}},
            "UK gender pay gap": {
                "measures": {
                    "mean_hourly_gap_pct": gap(mean(r[7] for r in men), mean(r[7] for r in women)),
                    "median_hourly_gap_pct": gap(median(r[7] for r in men), median(r[7] for r in women)),
                    "mean_bonus_gap_pct": gap(mean(paid_m), mean(paid_w)),
                    "median_bonus_gap_pct": gap(median(paid_m), median(paid_w)),
                    "men_receiving_bonus_pct": len(paid_m) / len(men) * 100,
                    "women_receiving_bonus_pct": len(paid_w) / len(women) * 100,
                    **quartiles,
                },
            },
        },
        "metrics": {
            "headcount": len(now),
            "average_headcount": avg,
            "separations": len(window),
            "turnover_pct": len(window) / avg * 100,
            "voluntary_turnover_pct": len(vol) / avg * 100,
            "involuntary_turnover_pct": len(invol) / avg * 100,
            "tenure_years": mean(days(r[3], as_of) / 365.25 for r in now),
        },
    })


# ---------------------------------------------------------------- projects
def projects():
    rows = [
        ["Ana", "Apollo", "2026-03-02", 8, "Yes", 8, 100, 800, 900, 500, "Yes", "2026-12-31"],
        ["Ana", "Apollo", "2026-03-03", 14, "Yes", 8, 100, 1400, 1500, 900, "Yes", "2026-12-31"],  # 1 Ana logs 26 h
        ["Ana", "Hermes", "2026-03-03", 12, "No", 0, 100, 0, 0, 600, "Yes", "2026-12-31"],
        ["Ben", "Apollo", "2026-03-04", 6, "Yes", 8, 120, 600, 720, 400, "Yes", "2026-12-31"],
        ["Ben", "Hermes", "2026-03-07", 5, "Yes", 0, 120, 600, 650, 300, "Yes", "2026-12-31"],  # 4 Saturday
        ["Cy", "Zeus", "2026-03-05", 7, "Yes", 8, 90, 630, 700, 350, "No", "2026-12-31"],  # 5 unapproved
        ["Cy", "Zeus", "2026-03-06", 8, "No", 8, 90, 0, 0, 400, "Yes", "2026-12-31"],
        ["Di", "Atlas", "2026-03-09", 6, "Yes", 8, 110, 600, 660, 300, "Yes", "2026-02-28"],  # 7 project closed
        ["Di", "Apollo", "2026-03-10", 8, "Yes", 8, 110, 880, 950, 450, "Yes", "2026-12-31"],
        ["Ana", "Apollo", "2026-03-11", 7, "Yes", 8, 100, 700, 760, 420, "Yes", "2026-12-31"],
    ]
    assert D("2026-03-07").weekday() == 5 and all(D(r[2]).weekday() < 5 for i, r in enumerate(rows) if i != 4)
    revenue = sum(r[8] for r in rows)
    write("projects", "timesheets", ["employee", "project", "work_date", "hours", "billable", "available_hours", "standard_rate", "billed_value", "revenue", "cost", "approved", "project_close"], rows, {
        "asOf": "2026-06-30",
        "checks": {
            "More than 24 hours per person per day": {"rows": [1]},
            "Hours on closed projects": {"rows": [7]},
            "Weekend entries": {"rows": [4]},
            "Unapproved entries": {"rows": [5]},
        },
        "metrics": {
            "hours": sum(r[3] for r in rows),
            "billable_utilization": sum(r[3] for r in rows if r[4] == "Yes") / sum(r[5] for r in rows) * 100,
            "realization": sum(r[7] for r in rows) / sum(r[3] * r[6] for r in rows) * 100,
            "margin": (revenue - sum(r[9] for r in rows)) / revenue * 100,
        },
    })


for build in (ledger, payables, receivables, sales_orders, sales_pipeline, hr, projects):
    build()
print("fixtures written")
