"use strict";

const model = require("../app/funding-review-model.js");
const records = require("../app/funding-review-records.json").records;
const {manifest,readHistorical}=require("../audit/pricing-baseline/read.cjs");
const current=process.argv.includes("--current");
const systems=current?require("../app/data/systems.json"):readHistorical("systems.json");
const fallback=readHistorical("forecast.json").metrics.fallback_at_risk_probability;
const snapshot=current?require("../app/data/snapshot.json").id:manifest.id;
const mode=current?"effective":"historical";
const candidates=model.prepare(systems,fallback,{mode});
const tracked = records.filter(({ stage }) => stage === "construction").map(({ systemId }) => systemId);
const budgets = [100e6, 250e6, 500e6, 1e9, 2e9];
const smallSystemPriority = .3;
const summaries = budgets.map((budget) => {
  const result = model.compare(candidates, records, tracked, budget, smallSystemPriority);
  const summarize = (set) => model.summarize(set, records);
  return {
    budget, before: summarize(result.original), screened: summarize(result.screened),
    ranking: summarize(result.baseline),
    entered: result.added.map(({ id }) => id),
    left: result.removed.map(({ id }) => id),
  };
});
console.log(JSON.stringify({ snapshot, mode, smallSystemPriority, tracked, summaries }, null, 2));
