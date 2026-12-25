"""Independently reproduce captured classic planner CSVs against their source snapshot."""
import argparse
import csv
import hashlib
import io
import json
import math
import re
import sys
from pathlib import Path
from statistics import mean, median
from urllib.parse import parse_qs

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'pipeline'))
from effective_pricing import POLICY, resolve
from optimizer import optimize


def load_snapshot(directory, snapshot_id):
    manifest = json.loads((directory / 'snapshot.json').read_text())
    if manifest['id'] != snapshot_id:
        return None

    def load(name):
        path = directory / name
        if not path.exists() and name == 'forecast.json':
            path = ROOT / 'app/data' / name
        raw = path.read_bytes()
        assert hashlib.sha256(raw).hexdigest() == manifest['sha256'][name], path
        return json.loads(raw)

    systems = load('systems.json')
    routes = load('routes.json')['routes']
    fallback = load('forecast.json')['metrics']['fallback_at_risk_probability']
    observed = [mean(values) if (values := [v for v in s['eq'] if v is not None]) else None for s in systems]
    midpoint = median(v for v in observed if v is not None)
    return systems, routes, fallback, [midpoint if v is None else v for v in observed]


def preview(path, cache):
    text = path.read_text(encoding='utf-8-sig')
    snapshot_id = re.search(r'^# Snapshot ([a-f0-9]{64});', text, re.M)[1]
    if snapshot_id not in cache:
        for directory in (ROOT / 'app/data', ROOT / 'audit/pricing-baseline/data'):
            if (snapshot := load_snapshot(directory, snapshot_id)) is not None:
                cache[snapshot_id] = snapshot
                break
        else:
            raise ValueError(f'No verified inputs for snapshot {snapshot_id}')
    systems, routes, fallback, equity = cache[snapshot_id]
    query = {key: values[0] for key, values in parse_qs(re.search(r'; scenario ([^;]+);', text)[1]).items()}
    budget = float(query['b']) * 1e6
    multiplier = float(query['m'])
    mode = query.get('pricing')
    prices = []
    if mode:
        assert f'; pricing_policy {POLICY["version"]};' in text
        scopes = json.loads(query.get('projects', '{}'))
        prices = [resolve(s, mode=mode, scopes=scopes, route=routes.get(s['id']) if int(query['c']) else None,
                          multiplier=multiplier) for s in systems]
        costs = [price['cost'] for price in prices]
    else:
        # Older CSVs predate the effective policy and reproduce snapshot-native prices.
        costs = []
        for s in systems:
            route = routes.get(s['id'])
            route_cost = route['cost'] if int(query['c']) and route and route['viable'] else s['cost']
            costs.append(min(s['cost'], route_cost) * multiplier)

    weights = []
    for s in systems:
        probability = s['pf'] if s['pf'] is not None else fallback
        weights.append(1 if s['failing'] else float(query['a']) if query['v'] == 'fixed' else
                       1 - (1 - probability) ** int(query['h']))
    benefit = [s['pop'] * w * (1 + float(query['l']) * e) for s, w, e in zip(systems, weights, equity)]
    chosen = optimize(costs, benefit, [s['conn'] for s in systems], budget, float(query['r']))
    rows = list(csv.DictReader(io.StringIO('\n'.join(line for line in text.splitlines() if not line.startswith('#')))))
    assert sorted(row['water_system_id'] for row in rows) == sorted(systems[i]['id'] for i in chosen), path
    assert sum(int(row['people']) for row in rows) == sum(systems[i]['pop'] for i in chosen)
    by_id = {s['id']: i for i, s in enumerate(systems)}
    for row in rows:
        i = by_id[row['water_system_id']]
        assert math.isclose(float(row['cost_usd']), costs[i], abs_tol=0.0001, rel_tol=0)
        assert math.isclose(float(row['allocation_weight']), weights[i], abs_tol=1e-12, rel_tol=0)
        if systems[i]['pf'] is not None:
            assert float(row['snapshot_probability']) == systems[i]['pf']
        if mode:
            assert row['pricing_mode'] == mode
            assert row['pricing_method'] == prices[i]['method']
            assert int(row['price_year']) == prices[i]['year']
            assert float(row['applied_multiplier']) == prices[i]['multiplier']
    assert sum(max(1, math.ceil(costs[i] / 250000)) * 250000 for i in chosen) <= budget
    return {
        'file': path.relative_to(ROOT).as_posix() if path.is_relative_to(ROOT) else path.name,
        'snapshot': snapshot_id, 'systems': len(chosen), 'people': sum(systems[i]['pop'] for i in chosen),
        'cost': sum(costs[i] for i in chosen), 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
        'python_membership': 'PASS',
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input-dir', type=Path, action='append', help='CSV directory; repeatable')
    parser.add_argument('--output', type=Path, default=Path('audit/release-qa/export-reconciliation.json'))
    args = parser.parse_args()
    directories = args.input_dir or [Path('audit/release-qa/browser'), Path('audit/demo')]
    cache = {}
    results = [preview(file, cache) for file in sorted(f for directory in directories for f in (ROOT / directory).glob('*.csv'))]
    assert results, 'No captured CSV exports found'
    (ROOT / args.output).write_text(json.dumps(results, indent=2) + '\n')
    print(json.dumps({'matched_csv_exports': len(results), 'result': 'PASS'}))
