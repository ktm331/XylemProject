import assert from 'node:assert/strict';
import test from 'node:test';
import {solveScopes} from '../app/v2/domain.mjs';
import {solvePortfolio} from '../app/v2/portfolio.mjs';

const candidate = (id, score, cost, options = {}) =>
  ({id, score, cost, population: score, systems:[id], ...options});

test('HiGHS agrees with the bounded reference on 30 reproducible problems', async () => {
  for (let seed = 1; seed <= 30; seed++) {
    const entries = Array.from({length:9}, (_,i) => candidate('P'+i, (17 * seed * (i+1))%43 + 1,
      (7 * seed + 17 * i)%27 + 1, {systems:['S'+(i%6)]}));
    const budget = 10 + (13 * seed)%40;
    const reference = solveScopes(entries, budget);
    const actual = await solvePortfolio(entries, budget);
    assert.equal(actual.status, 'optimal');
    assert.equal(actual.score, reference.score);
    assert(actual.cost <= budget);
    assert(actual.incumbent);
  }
});

test('annual program budgets, required projects, exclusions and prerequisites compose', async () => {
  const entries = [
    candidate('survey',1,4,{small:true,region:'North',schedule:{2026:4},eligiblePrograms:['A']}),
    candidate('build',10,8,{small:true,region:'North',requires:['survey'],schedule:{2026:2,2027:6},eligiblePrograms:['A']}),
    candidate('alternative',12,8,{systems:['build'],schedule:{2027:8},eligiblePrograms:['A']}),
    candidate('other',5,5,{schedule:{2026:5},eligiblePrograms:['B']}),
    candidate('no-schedule',100,1,{eligiblePrograms:['B']}),
  ];
  const programs = [{id:'A',annual:{2026:6,2027:6}},{id:'B',annual:{2026:5}}];
  const result = await solvePortfolio(entries,17,{programs, required:['build'],smallMinimum:12,regionalMinimums:{North:12}});
  assert.deepEqual(result.ids,['survey','build','other']);
  assert.deepEqual(result.assignments.map(a=>a.program),['A','A','B']);
  assert.match(result.decisions['no-schedule'],/schedule/);
  const infeasible = await solvePortfolio(entries,17,{programs,required:['build'],excluded:['survey']});
  assert.equal(infeasible.status,'infeasible');
  assert.equal(infeasible.incumbent,false);
  const insufficient = await solvePortfolio(entries,3,{smallMinimum:10});
  assert.equal(insufficient.status,'infeasible');
  await assert.rejects(solvePortfolio(entries,17,{timeLimit:0}));
});

test('objective presets, timeout statuses and alternative groups', async () => {
  const entries=[
    candidate('a',10,12,{population:1,exclusiveGroups:['choice']}),
    candidate('b',2,8,{population:15,exclusiveGroups:['choice']}),
    candidate('c',1,3,{reason:'Unknown cost'}),
  ];
  assert.deepEqual((await solvePortfolio(entries,20,{objective:'population'})).ids,['b']);
  assert.deepEqual((await solvePortfolio(entries,20,{objective:{compliance:2,population:.1}})).ids,['a']);
  const workload=Array.from({length:600},(_,i)=>candidate('P'+i,1+(i*37)%271,1+(i*67)%107));
  const limited=await solvePortfolio(workload,11000,{timeLimit:.001});
  assert(['time limit','optimal'].includes(limited.status),limited.status);
  assert(limited.cost<=11000);
});
