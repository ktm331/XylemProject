import {isMoney} from './domain.mjs';
import loadHighs from './vendor/highs/highs.mjs';

export const PORTFOLIO_MODEL = 'scope-highs-milp-v2';
export const OBJECTIVES = {
  compliance: 'Compliance priority',
  population: 'Reported population coverage',
  equity: 'Equity priority',
  efficiency: 'Reported population per modeled gap',
  readiness: 'Documentation readiness',
};
let engine;

export function objectiveScore(candidate, objective) {
  const values = {
    compliance: candidate.score,
    population: candidate.population,
    equity: candidate.equityScore ?? 0,
    efficiency: candidate.cost > 0 ? candidate.population / (candidate.cost / 1e6) : 0,
    readiness: candidate.readinessScore ?? 0,
  };
  if (typeof objective === 'string' && Object.hasOwn(values, objective)) return values[objective];
  if (!objective || typeof objective !== 'object' || Array.isArray(objective) ||
      !Object.keys(objective).length || !Object.keys(objective).every(key =>
        Object.hasOwn(values, key) && Number.isFinite(objective[key]) && objective[key] >= 0 && objective[key] <= 100)) {
    throw Error('Invalid objective weights.');
  }
  return Object.entries(objective).reduce((sum, [key, weight]) => sum + weight * values[key], 0);
}

function build(candidates, budget, options) {
  if (!isMoney(budget)) throw Error('Invalid budget.');
  const data = new Map();
  const required = new Set(options.required ?? []);
  const excluded = new Set(options.excluded ?? []);
  const programs = options.programs ?? [];
  const hasPrograms = programs.length > 0;
  const phases = /^[1-2]\d{3}$/;
  const contains = (values, predicate) => Array.isArray(values) && values.every(predicate)
    && new Set(values).size === values.length;
  const validLimits = options.smallMinimum === undefined || isMoney(options.smallMinimum);
  const regional = options.regionalMinimums ?? {};
  if (!validLimits || !Object.values(regional).every(isMoney)) throw Error('Invalid allocation minimum.');
  if (!contains(programs.map(f => f.id), id => typeof id === 'string' && id.length > 0) || programs.some(f =>
    !f.annual || !Object.keys(f.annual).length ||
    Object.entries(f.annual).some(([year, value]) => !phases.test(year) || !isMoney(value))
  )) throw Error('Invalid funding program or annual budget.');

  const variables = [];
  const rows = [];
  const unsatisfied = [];
  const decisions = {};
  const group = new Map();
  const caps = new Map();
  const useVar = (map, key, term) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(term);
  };

  for (const c of candidates) {
    if (typeof c.id !== 'string' || !c.id || data.has(c.id)) throw Error('Invalid or duplicate candidate ID.');
    const item = {candidate: c, terms: []};
    data.set(c.id, item);
    if (c.reason || excluded.has(c.id)) {
      decisions[c.id] = c.reason || 'Excluded by scenario';
      continue;
    }
    if (!isMoney(c.cost) || c.cost === 0 || !Array.isArray(c.systems) || !c.systems.length ||
        !contains(c.systems, id => typeof id === 'string') ||
        ![c.score, c.population].every(n => Number.isFinite(n) && n >= 0)) throw Error('Invalid eligible candidate.');
    const score = objectiveScore(c, options.objective ?? 'compliance');
    if (!Number.isFinite(score) || score < 0) throw Error('Invalid candidate objective score.');
    const groups = [...c.systems.map(id => 'system:' + id), ...(c.exclusiveGroups ?? []).map(id => 'option:' + id)];
    const schedule = c.schedule ?? {};
    if (Object.entries(schedule).some(([year, amount]) => !phases.test(year) || !isMoney(amount)) ||
        (Object.keys(schedule).length && Object.values(schedule).reduce((a, b) => a + b, 0) !== c.cost)) {
      throw Error('Implementation schedule must allocate the full remaining gap for ' + c.id);
    }
    const eligible = hasPrograms ? programs.filter(p => c.eligiblePrograms?.includes(p.id) &&
      Object.keys(schedule).length && Object.keys(schedule).every(year => Object.hasOwn(p.annual, year))) : [null];
    if (!eligible.length) decisions[c.id] = 'No documented eligible program and complete annual schedule';
    for (const program of eligible) {
      const i = variables.length;
      variables.push({i, c, score, program: program?.id ?? null});
      item.terms.push([i, 1]);
      for (const key of groups) useVar(group, key, [i, 1]);
      if (program) for (const [year, amount] of Object.entries(schedule)) useVar(caps, JSON.stringify([program.id, year]), [i, amount]);
    }
  }

  function row(terms, op, bound, label) {
    const active = terms.filter(([, coefficient]) => coefficient !== 0);
    if (active.length) rows.push({terms:active, op, bound, label});
    else if (op === '>=' && bound > 0 || op === '=' && bound !== 0) unsatisfied.push(label);
  }
  const allCosts = variables.map(v => [v.i, v.c.cost]);
  row(allCosts, '<=', budget, 'Total budget');
  for (const [key, terms] of group) if (terms.length > 1) row(terms, '<=', 1, key);
  for (const p of programs) for (const [year, limit] of Object.entries(p.annual))
    row(caps.get(JSON.stringify([p.id, year])) ?? [], '<=', limit, p.id + ' · ' + year);
  for (const id of required) {
    row(data.get(id)?.terms ?? [], '=', 1, 'Required scope ' + id);
  }
  for (const [id, {candidate, terms}] of data) {
    if (terms.length > 1) row(terms, '<=', 1, 'One program for ' + id);
    for (const dependency of candidate.requires ?? []) {
      if (dependency === id) throw Error('A scope cannot require itself.');
      const prereq = data.get(dependency)?.terms ?? [];
      row([...terms, ...prereq.map(([i]) => [i, -1])], '<=', 0, id + ' requires ' + dependency);
    }
  }
  if (options.smallMinimum) row(allCosts.filter(([i]) => variables[i].c.small === true), '>=', options.smallMinimum, 'Small-system minimum');
  for (const [region, amount] of Object.entries(regional))
    row(allCosts.filter(([i]) => variables[i].c.region === region), '>=', amount, region + ' minimum');
  return {variables, rows, unsatisfied, decisions};
}

const expression = terms => terms.map(([i, n], index) =>
  (n < 0 ? '- ' : index ? '+ ' : '') + Math.abs(n) + ' x' + i).join(' ');
const coefficientTotal = (row, selected) => row.terms.reduce((sum, [i, n]) => sum + (selected.has(i) ? n : 0), 0);

function signedViolations(rows, selected) {
  return rows.filter(row => {
    const value = coefficientTotal(row, selected);
    return row.op === '<=' ? value > row.bound : row.op === '>=' ? value < row.bound : value !== row.bound;
  });
}

function summarize(variables, selected) {
  const items = variables.filter(v => selected.has(v.i));
  return {
    ids: items.map(v => v.c.id), cost: items.reduce((sum, v) => sum + v.c.cost, 0),
    score: items.reduce((sum, v) => sum + v.score, 0), population: items.reduce((sum, v) => sum + v.c.population, 0),
    assignments: items.map(v => ({id:v.c.id, program:v.program, schedule:v.c.schedule ?? {}})),
  };
}

function comparator(problem, priority) {
  const {variables, rows, unsatisfied} = problem;
  const selected = new Set();
  const upper = rows.filter(row => row.op === '<=');
  const upperByVariable = new Map();
  for (const row of upper) for (const [i, coefficient] of row.terms) {
    if (coefficient <= 0) continue;
    if (!upperByVariable.has(i)) upperByVariable.set(i, []);
    upperByVariable.get(i).push(row);
  }
  for (const v of [...variables].sort((a,b) => priority(b) - priority(a) || a.i - b.i)) {
    selected.add(v.i);
    if (signedViolations(upperByVariable.get(v.i) ?? [], selected).length) selected.delete(v.i);
  }
  const issues = [...unsatisfied, ...signedViolations(rows, selected).map(r => r.label)];
  return {...summarize(variables, issues.length ? new Set() : selected),
    status: issues.length ? 'no feasible comparator' : 'feasible heuristic', unresolved:issues};
}

export async function solvePortfolio(candidates, budget, options = {}) {
  const limit = options.timeLimit ?? 8;
  if (!Number.isFinite(limit) || limit < .001 || limit > 60) throw Error('Time limit must be between 0.001 and 60 seconds.');
  const problem = build(candidates, budget, options);
  const {variables, rows, unsatisfied, decisions} = problem;
  const greedy = comparator(problem, v => v.score / v.c.cost);
  const policy = comparator(problem, v => v.c.score);
  const base = {greedy, policy};
  if (unsatisfied.length) return {...base, ...summarize(variables, new Set()), status:'infeasible', incumbent:false, gap:null, unresolved:unsatisfied, decisions};
  if (!variables.length) return {...base, ...summarize(variables, new Set()), status:'no eligible candidates', incumbent:false, gap:null, unresolved:[], decisions};

  const lp = [
    'Maximize', ' objective: ' + expression(variables.map(v => [v.i, v.score])),
    'Subject To', ...rows.map((r, i) => ' r' + i + ': ' + expression(r.terms) + ' ' + r.op + ' ' + r.bound),
    'Binary', ...variables.map(v => ' x' + v.i), 'End',
  ].join('\n');
  const highs = await (engine ??= loadHighs());
  const result = highs.withModel({format:'lp', data:lp}, model => {
    model.options.set({output_flag:false, time_limit:limit, mip_rel_gap:0, mip_abs_gap:0, random_seed:0});
    model.run();
    const code = model.getModelStatus();
    const codes = highs.constants.modelStatus;
    const status = code === codes.optimal ? 'optimal' : code === codes.infeasible ? 'infeasible'
      : code === codes.timeLimit ? 'time limit' : `solver termination (${code})`;
    const incumbent = model.info.get('primal_solution_status') === highs.constants.solutionStatus.feasible;
    const selected = new Set();
    if (incumbent) {
      // The parser may order columns by first mention. Resolve names explicitly.
      const {colValue} = model.getSolution();
      for (const v of variables) if (colValue[model.getColByName('x' + v.i)] > .5) selected.add(v.i);
      if (signedViolations(rows, selected).length) throw Error('Solver incumbent failed independent constraint verification.');
    }
    const gap = incumbent ? model.info.get('mip_gap') : null;
    const unresolved = status === 'optimal' ? [] : status === 'infeasible' ? ['No portfolio satisfies the selected model constraints.']
      : [incumbent ? 'Optimality is unresolved.' : 'No feasible incumbent was returned.'];
    return {...summarize(variables, selected), status, incumbent, gap:Number.isFinite(gap) ? gap : null, unresolved, decisions};
  });
  const selected = new Set(result.ids);
  const selectedVars = new Set(variables.filter(v => result.assignments.some(a => a.id === v.c.id && a.program === v.program)).map(v => v.i));
  for (const v of variables) {
    if (selected.has(v.c.id)) continue;
    const proposed = new Set([...selectedVars, v.i]);
    const blocking = signedViolations(rows, proposed).map(r => r.label);
    decisions[v.c.id] = blocking.length ? 'Adding to this portfolio conflicts with ' + blocking.slice(0, 3).join(', ')
      : result.incumbent ? 'Outside the selected portfolio under this objective' : 'No verified portfolio for this run';
  }
  return {...base, ...result};
}
