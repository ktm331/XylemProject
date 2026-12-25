"""Cross-check the effective browser pricing and every selected ID in Python."""
import json
import statistics
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))

from effective_pricing import POLICY, resolve
from optimizer import optimize


def test_current_effective_scenario_parity():
    result = json.loads(subprocess.check_output(["node", "tests/current_effective_pricing.cjs"], cwd=ROOT))
    data = ROOT / "app/data"
    systems = json.loads((data / "systems.json").read_text())
    routes = json.loads((data / "routes.json").read_text())["routes"]
    fallback = json.loads((data / "forecast.json").read_text())["metrics"]["fallback_at_risk_probability"]
    equity = [
        statistics.mean(available) if (available := [value for value in system["eq"] if value is not None]) else None
        for system in systems
    ]
    median = statistics.median(value for value in equity if value is not None)
    assert result["policy"] == POLICY["version"]
    for example in result["results"]:
        settings = example["scenario"]
        costs = [
            resolve(
                system, mode=settings["mode"], scopes=settings.get("scopes"),
                route=routes.get(system["id"]) if settings.get("c") else None,
                multiplier=settings.get("m", 1),
            )["cost"] for system in systems
        ]
        assert example["prices"] == costs
        benefits = []
        for system, score in zip(systems, equity):
            if system["failing"]:
                risk = 1
            elif settings.get("v") == "fixed":
                risk = settings["a"]
            else:
                probability = fallback if system.get("pf") is None else system["pf"]
                risk = 1 - (1 - probability) ** settings.get("h", 5)
            benefits.append(system["pop"] * risk * (1 + settings.get("l", 1) * (median if score is None else score)))
        chosen = optimize(costs, benefits, [system["conn"] for system in systems], settings["b"] * 1e6, settings["r"])
        assert [systems[i]["id"] for i in chosen] == example["ids"]
