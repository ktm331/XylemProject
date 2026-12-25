"use strict";

const assert = require("node:assert/strict");
const model = require("../app/funding-review-model.js");
const pricing = require("../app/project-pricing.js");
const systems = require("../app/data/systems.json");
const routes = require("../app/data/routes.json").routes;
const records = require("../app/funding-review-records.json").records;
const fallback = require("../app/data/forecast.json").metrics.fallback_at_risk_probability;
const snapshot = require("../app/data/snapshot.json").id;

const robbins = systems.find(s => s.id === "CA5100107");
const route = {viable: true, cost: 100, receiver_name: "Synthetic receiver"};
assert.equal(pricing.resolve(robbins, {route, multiplier: 2}).cost, 8e6);
assert.equal(pricing.resolve(robbins, {mode: "blended", route, multiplier: 2}).cost, robbins.cost * 2);
assert.equal(pricing.resolve(robbins, {scopes: {[robbins.id]: ["centralized"]}, route, multiplier: 2}).cost, 2342388);
const generic = {...robbins, id: "TEST"};
assert.equal(pricing.resolve(generic, {route, multiplier: 2}).cost, 200);
assert.equal(pricing.resolve({...generic, cost: null}).cost, null);
assert.equal(pricing.resolve({...generic, cost: 0}).cost, 0);

const scenarios = [
  {mode: "blended", b: 500, r: 0},
  {mode: "effective", b: 500, r: 0},
  {mode: "effective", b: 500, r: .3},
  {mode: "effective", b: 250, r: .15, c: 1, m: 1.25, l: 2, h: 7},
  {mode: "effective", b: 1500, r: 0, c: 1, m: .75, v: "fixed", a: .4, scopes: {[robbins.id]: ["centralized"]}},
];

const results = scenarios.map(scenario => {
  const pool = model.prepare(systems, fallback, scenario, routes);
  const london = model.compare(pool, records, ["CA5410017"], scenario.b * 1e6, scenario.r);
  const east = model.compare(pool, records, ["CA5401003"], scenario.b * 1e6, scenario.r);
  return {
    scenario, prices: pool.map(p => p.cost), ids: london.original.map(s => s.id),
    before: model.summarize(london.original, records), after: model.summarize(london.screened, records),
    added: london.added.map(s => s.id), removed: london.removed.map(s => s.id),
    eastChanges: east.added.length + east.removed.length,
  };
});
assert.deepEqual(results[1].ids, results[0].ids);
assert.equal(results[1].before.cost, 490434387);
assert.equal(results[1].before.population, 366486);
assert.equal(results[2].before.cost, 488778447);
assert.deepEqual(results[2].removed, ["CA5410017"]);
assert.deepEqual(results[2].added, ["CA2000602", "CA3601085", "CA5010007", "CA5400711"]);
assert.equal(results[2].eastChanges, 0);
console.log(JSON.stringify({snapshot, policy: pricing.version, results}));
