"""Select California planning costs using the browser's versioned policy.

Calibration and historical snapshot builders deliberately keep blended inputs.
Use this adapter when reproducing the effective-price browser scenarios.
"""
import json
import math
import re
from pathlib import Path

POLICY = json.loads((Path(__file__).resolve().parents[1] / "app/pricing-policy.json").read_text())
MODES = {"effective", "blended", "historical"}


def valid_cost(amount):
    return type(amount) in (int, float) and math.isfinite(amount) and amount >= 0


def resolve(system, *, mode="effective", scopes=None, route=None, multiplier=1):
    if mode not in MODES or not valid_cost(multiplier) or not 0.5 <= multiplier <= 2:
        raise ValueError("Invalid pricing mode or sensitivity multiplier")
    amount = system.get("cost")
    year = POLICY["benchmarkYear"]
    method = "historical" if mode == "historical" else "blended"
    if mode == "effective":
        by_type = {item["id"]: item for item in POLICY["types"]}
        requested = (scopes or {}).get(system["id"])
        ids = list(dict.fromkeys(requested)) if isinstance(requested, list) and all(
            isinstance(item, str) for item in requested
        ) else []
        types = [by_type.get(item) for item in ids]
        status = "failing" if system["failing"] else "at_risk"
        connections = system.get("conn")
        published = POLICY["published"].get(system["id"])
        if (
            types and valid_cost(connections) and connections > 0
            and not re.search(r"school|elementary|high school|academy", system["name"], re.I)
            and all(item is not None and item[status] is not None for item in types)
            and sum(item.get("primary", False) for item in types) <= 1
        ):
            amount = math.floor(connections * sum(item[status] for item in types) + 0.5)
            method = "scope-benchmark"
        elif published and re.search(published["namePattern"], system["name"], re.I):
            amount, year, method = published["cost"], published["year"], "published-budget"
        elif route and route.get("viable") and valid_cost(route.get("cost")) and (
            not valid_cost(amount) or route["cost"] < amount
        ):
            amount, method = route["cost"], "route-screening"
    factor = 1 if method == "published-budget" or mode == "historical" else multiplier
    return {
        "cost": amount * factor if valid_cost(amount) else None,
        "method": method if valid_cost(amount) else "unknown",
        "year": year,
        "multiplier": factor,
    }
