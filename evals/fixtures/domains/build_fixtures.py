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


for build in (ledger, sales_orders, hr):
    build()
print("fixtures written")
