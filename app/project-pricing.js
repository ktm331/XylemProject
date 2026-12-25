/* Shared price selection for the California system-level planning model. */
(function (root) {
  "use strict";
  let policy;
  const modes = {effective: "Current effective prices", blended: "Current blended estimates", historical: "Original frozen prices"};
  const configure = (data) => { policy = data; };
  const validCost = (amount) => Number.isFinite(amount) && amount >= 0;

  function estimate(system, ids) {
    if (!Array.isArray(ids) || !ids.length || /school|elementary|high school|academy/i.test(system.name)) return null;
    const connections = Number(system.conn);
    if (!Number.isFinite(connections) || connections <= 0) return null;
    const key = system.failing ? "failing" : "at_risk";
    const selected = [...new Set(ids)].map(id => policy.types.find(type => type.id === id));
    if (selected.some(type => !type || type[key] == null) || selected.filter(type => type.primary).length > 1) return null;
    return {
      cost: Math.round(connections * selected.reduce((sum, type) => sum + type[key], 0)),
      label: selected.map(type => type.name).join(" + "), year: policy.benchmarkYear, source: policy.benchmarkSource,
    };
  }

  function verified(system) {
    const record = policy.published[system.id];
    return record && new RegExp(record.namePattern, "i").test(system.name) ? record : null;
  }

  function resolve(system, {mode = "effective", scopes = {}, route = null, multiplier = 1} = {}) {
    if (!Object.hasOwn(modes, mode) || !Number.isFinite(multiplier) || multiplier < 0.5 || multiplier > 2) {
      throw new Error("Invalid pricing mode or sensitivity multiplier");
    }
    const blended = {cost: system.cost, method: mode === "historical" ? "historical" : "blended",
      year: policy.benchmarkYear, label: modes[mode === "historical" ? "historical" : "blended"], source: policy.benchmarkSource};
    const scope = mode === "effective" ? estimate(system, scopes[system.id]) : null;
    const published = mode === "effective" ? verified(system) : null;
    let basis = blended;
    if (scope) basis = {...scope, method: "scope-benchmark"};
    else if (published) basis = {...published, method: "published-budget"};
    else if (mode === "effective" && route?.viable && validCost(route.cost) && (!validCost(blended.cost) || route.cost < blended.cost)) {
      basis = {...blended, cost: route.cost, method: "route-screening", label: "Consolidate into " + route.receiver_name};
    }
    const appliedMultiplier = basis.method === "published-budget" || mode === "historical" ? 1 : multiplier;
    const cost = validCost(basis.cost) ? basis.cost * appliedMultiplier : null;
    return {cost, unadjustedCost: validCost(basis.cost) ? basis.cost : null, year: basis.year,
      label: cost === null ? "Unknown" : basis.label, method: cost === null ? "unknown" : basis.method,
      source: basis.source, currency: "USD", multiplier: appliedMultiplier};
  }

  function readScenario(params, systems, defaults, maxBudget, initialReserve = defaults.small_reserve) {
    function read(key, fallback, min, max, step) {
      if (!params.get(key)?.trim()) return fallback;
      const value = Number(params.get(key));
      return Number.isFinite(value) ? Math.min(max, Math.max(min, Number((Math.round(value / step) * step).toFixed(10)))) : fallback;
    }
    let saved = {};
    try { saved = JSON.parse(params.get("projects") || "{}") ?? {}; } catch { /* Invalid shared scope data. */ }
    const scopes = Object.fromEntries(systems.filter(s => estimate(s, saved[s.id])).map(s => [s.id, saved[s.id]]));
    return { b: read("b", 500, 25, maxBudget, 5), l: read("l", defaults.lambda_eq, 0, 3, .1),
      h: read("h", defaults.horizon_years, 1, 10, 1), v: params.get("v") === "fixed" ? "fixed" : "fc",
      a: read("a", defaults.at_risk_weight, .1, 1, .05), r: read("r", initialReserve, 0, .6, .05),
      c: Number(params.get("c")) ? 1 : 0, m: read("m", 1, .5, 2, .05),
      mode: params.get("pricing") === "blended" ? "blended" : "effective", scopes };
  }

  function verifyPolicy(build, load) {
    if (!build.sha256["pricing-policy.json"]) throw new Error("Missing pricing policy digest");
    return load("pricing-policy.json", build.sha256["pricing-policy.json"]).then(configure);
  }

  const api = {configure, verifyPolicy, estimate, verified, resolve, readScenario, modes,
    get types() { return policy.types; }, get source() { return policy.benchmarkSource; },
    get version() { return policy.version; }};
  if (typeof module === "undefined") root.XylemPricing = api;
  else {
    configure(require("./pricing-policy.json"));
    module.exports = api;
  }
})(typeof window === "undefined" ? globalThis : window);
