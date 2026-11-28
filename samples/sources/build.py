"""Generates the three fictional sample files (spec §5.8: generated fictional data, no real people or companies).
Each file carries a few realistic problems for the audit to find. Seeded, so the files never change.
Run from the repo root:  python3 -I samples/sources/build.py
"""

import csv
import random
from datetime import date, timedelta
from pathlib import Path

OUT = Path(__file__).parent
rng = random.Random(20261127)
FIRST = ["Ana", "Ben", "Cara", "Dev", "Eli", "Fay", "Gus", "Hana", "Ivo", "Jun", "Kai", "Lena", "Max", "Nia", "Omar", "Pia", "Quin", "Rosa", "Sam", "Tara"]
LAST = ["Ortiz", "Cho", "Diaz", "Rao", "Park", "Lin", "Moe", "Sato", "Kerr", "Lund", "Nash", "Odum", "Pratt", "Quist", "Roth", "Silva"]


def write(name, header, rows):
    with open(OUT / name, "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(header)
        w.writerows(rows)


def day(start, span):
    return (start + timedelta(days=rng.randrange(span))).isoformat()


def hr():
    depts = ["Sales", "Operations", "Finance", "Engineering", "Support"]
    rows = []
    for i in range(1, 221):
        gender = rng.choice(["F", "M"])
        dept = rng.choice(depts)
        hired = day(date(2015, 1, 1), 3800)
        left = day(date(2025, 7, 1), 360) if rng.random() < 0.14 else ""
        exit_type = rng.choice(["Voluntary", "Voluntary", "Involuntary"]) if left else ""
        base = {"Engineering": 42, "Finance": 36, "Sales": 30, "Operations": 26, "Support": 22}[dept]
        pay = round(base * rng.uniform(0.85, 1.25) * (0.92 if gender == "F" else 1.0), 2)
        bonus = round(rng.uniform(500, 4000), 0) if rng.random() < (0.45 if gender == "F" else 0.6) else 0
        promoted = "Yes" if rng.random() < (0.18 if gender == "F" else 0.3) else "No"
        manager = f"K{rng.randint(1, max(1, i - 1)):04d}" if i > 1 else ""
        rows.append([f"K{i:04d}", f"{rng.choice(FIRST)} {rng.choice(LAST)}", dept, gender, hired, left, exit_type, manager, pay, bonus, promoted])
    rows[40][5] = "2014-06-30"  # left before joining
    rows[77][0] = rows[76][0]  # duplicate employee id
    rows[10][7], rows[11][7] = "K0012", "K0011"  # reporting loop
    write("hr-kestrel.csv", ["employee_id", "full_name", "department", "gender", "hire_date", "termination_date", "exit_type", "manager_id", "hourly_pay", "bonus", "promoted"], rows)


def ledger():
    accounts = ["Cash", "Revenue", "Payroll Expense", "Rent Expense", "Accounts Payable", "Accounts Receivable", "Office Supplies"]
    users = ["mlund", "skerr", "tnash", "rquist"]
    rows = []
    for k in range(360):
        amount = round(rng.lognormvariate(6.2, 1.1), 2)
        posted = day(date(2026, 1, 1), 300)
        debit, credit = rng.sample(accounts, 2)
        user = rng.choice(users)
        rows += [[f"JE{k:05d}", debit, posted, amount, 0, user, "2026-10-31"], [f"JE{k:05d}", credit, posted, 0, amount, user, "2026-10-31"]]
    rows += [["JE09001", "Suspense", "2026-10-30", 25000, 0, "zz_temp", "2026-10-31"], ["JE09001", "Cash", "2026-10-30", 0, 24000, "zz_temp", "2026-10-31"]]
    rows += [["JE09002", "Revenue", "2026-11-04", 0, 3100, "skerr", "2026-10-31"], ["JE09002", "Cash", "2026-11-04", 3100, 0, "skerr", "2026-10-31"]]
    write("gl-journal.csv", ["entry", "account", "posting_date", "debit", "credit", "posted_by", "close_date"], rows)


def sales_orders():
    """A year of order lines with a negative quantity, a price outlier, a discount outlier, weekend orders and a
    line entered twice. Its own seeded generator, so it never changes the other files."""
    own = random.Random(20261128)
    customers = ["Alder Home Goods", "Birchway Outfitters", "Calder & Sons", "Dunmore Cafe Supply", "Eastgate Hardware", "Fenwick Studio", "Glenrose Florists", "Hartley Bikes", "Islay Kitchens", "Juniper Books", "Kestrel Labs", "Linden Pharmacy"]
    products = {"Desk lamp": 42.0, "Office chair": 189.0, "Notebook pack": 9.5, "Monitor arm": 74.0, "Cable kit": 18.0, "Standing mat": 55.0}
    rows = []
    order = 50000
    start = date(2025, 11, 3)
    while len(rows) < 900:
        when = start + timedelta(days=own.randrange(360))
        if when.weekday() >= 5:
            continue
        order += 1
        customer = own.choice(customers)
        for line, (product, price) in enumerate(own.sample(list(products.items()), own.randint(1, 3)), start=1):
            qty = own.randint(1, 12)
            discount = own.choice([0, 0, 0, 0.05, 0.05, 0.1])
            rows.append([f"SO-{order}", line, customer, when.isoformat(), product, qty, price, discount, round(qty * price * (1 - discount), 2)])
    rows[120][5] = -6  # negative quantity
    rows[120][8] = round(-6 * rows[120][6] * (1 - rows[120][7]), 2)
    rows[300][6] = 1890.0  # price keyed ten times too high
    rows[300][8] = round(rows[300][5] * 1890.0 * (1 - rows[300][7]), 2)
    rows[450][7] = 0.85  # discount far outside the usual 0-10%
    rows[450][8] = round(rows[450][5] * rows[450][6] * 0.15, 2)
    rows[600][3] = "2026-06-13"  # a Saturday
    rows[601][3] = "2026-06-14"  # a Sunday
    twice = list(rows[700])  # the same line entered twice, under the next line number
    twice[1] = 9
    rows.append(twice)
    write("sales-orders.csv", ["order_no", "line_no", "customer", "order_date", "product", "quantity", "unit_price", "discount", "revenue"], rows)


for build in (hr, ledger, sales_orders):
    build()
print("sample sources written")
