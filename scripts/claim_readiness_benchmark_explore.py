#!/usr/bin/env python3
"""Exploratory (NOT pre-registered) analysis for claim-readiness benchmark v1.

Explains three results of the frozen run from the source data itself:
  1. which homes produce the clean-data PHYSICALLY_POSSIBLE blocks, and by how much
     their readings exceed the recorded capacity;
  2. the customer-months with zero recorded generation (the undetected inflated and
     double claims);
  3. how detection of a GG/GC swap without a record depends on system size.

Usage: python3 -I scripts/claim_readiness_benchmark_explore.py <source dir> <out json>
Uses the same inclusion rule (every day has GG and GC) and the same screen
(reading > capacity x 0.5 h x 1.1). Writes aggregates only.
"""
import csv
import json
import sys
from collections import defaultdict
from datetime import date, datetime

MARGIN = 1.1
FILES = ["Solar home 2010-2011.csv", "Solar home 2011-2012.csv", "Solar home 2012-2013.csv"]


def parse_date(text):
    for fmt in ("%d-%b-%y", "%d/%m/%Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            pass
    raise ValueError(text)


def main(source, out):
    # (customer, yyyy-mm) -> per-month aggregates
    days = defaultdict(lambda: defaultdict(set))
    gg_total = defaultdict(float)
    gg_peak = defaultdict(float)
    gc_peak = defaultdict(float)
    capacity = {}
    for name in FILES:
        with open(f"{source}/{name}", newline="") as handle:
            reader = csv.reader(handle)
            next(reader)
            next(reader)
            for row in reader:
                if not row or not row[0]:
                    continue
                cust, cap, cat, day = int(row[0]), float(row[1]), row[3], parse_date(row[4])
                capacity[cust] = cap
                key = (cust, f"{day.year}-{day.month:02d}")
                values = [float(v) for v in row[5:53]]
                days[key][cat].add(day)
                if cat == "GG":
                    gg_total[key] += sum(values)
                    gg_peak[key] = max(gg_peak[key], max(values))
                elif cat == "GC":
                    gc_peak[key] = max(gc_peak[key], max(values))

    def month_days(ym):
        y, m = map(int, ym.split("-"))
        nxt = date(y + (m == 12), m % 12 + 1, 1)
        return (nxt - date(y, m, 1)).days

    included = [k for k, cats in days.items()
                if len(cats["GG"]) == month_days(k[1]) and len(cats["GC"]) == month_days(k[1])]
    limit = lambda cust: capacity[cust] * 0.5 * MARGIN

    clean_blocks = [k for k in included if gg_peak[k] > limit(k[0]) + 1e-9]
    by_customer = defaultdict(int)
    for cust, _ in clean_blocks:
        by_customer[cust] += 1
    ratios = sorted(gg_peak[k] / (capacity[k[0]] * 0.5) for k in clean_blocks)
    customers_any_month = {k[0] for k in included}

    zero = [k for k in included if round(gg_total[k], 6) == 0]

    buckets = [(0, 1.0), (1.0, 1.5), (1.5, 2.0), (2.0, 3.0), (3.0, 100)]
    swap = []
    for lo, hi in buckets:
        cases = [k for k in included if lo <= capacity[k[0]] < hi]
        caught = [k for k in cases if gc_peak[k] > limit(k[0]) + 1e-9]
        swap.append({"capacity_kwp": f"[{lo}, {hi})", "customer_months": len(cases),
                     "swap_blocked_without_record": len(caught),
                     "rate": round(len(caught) / len(cases), 4) if cases else None})

    result = {
        "schema": "policylab.claim_readiness_benchmark_exploratory.v1",
        "pre_registered": False,
        "note": "Post-hoc analysis of the frozen run's source data. Explains results; does not change them.",
        "customer_months_included": len(included),
        "clean_physically_possible_blocks": {
            "customer_months": len(clean_blocks),
            "customers": len(by_customer),
            "customers_in_dataset": len(customers_any_month),
            "top_customers_share": round(sum(sorted(by_customer.values(), reverse=True)[:10]) / len(clean_blocks), 4) if clean_blocks else None,
            "customers_with_12_or_more_blocked_months": sum(1 for v in by_customer.values() if v >= 12),
            "peak_half_hour_over_recorded_capacity": {
                "min": round(ratios[0], 3) if ratios else None,
                "median": round(ratios[len(ratios) // 2], 3) if ratios else None,
                "max": round(ratios[-1], 3) if ratios else None,
            },
            "blocked_months_per_customer": dict(sorted(((str(k), v) for k, v in by_customer.items()), key=lambda kv: -kv[1])),
        },
        "zero_generation_customer_months": {"count": len(zero), "customers": len({k[0] for k in zero})},
        "swap_detection_without_record_by_capacity": swap,
    }
    with open(out, "w") as handle:
        json.dump(result, handle, indent=2)
        handle.write("\n")
    print(json.dumps({k: v for k, v in result.items() if k != "clean_physically_possible_blocks"}, indent=1))
    c = result["clean_physically_possible_blocks"]
    print({k: v for k, v in c.items() if k != "blocked_months_per_customer"})


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
