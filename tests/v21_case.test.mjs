import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {emptyStore, finance, scopeCandidates, lifecycle} from '../app/v2/domain.mjs';
import {validateAndMigrate} from '../app/v2/storage.mjs';
import {solvePortfolio} from '../app/v2/portfolio.mjs';
import {componentTotal, escalate, loanSchedule} from '../app/v2/scope-pricing.mjs';
import {corridorMetrics} from '../app/v2/connections.mjs';

const read=name=>JSON.parse(readFileSync(new URL('../'+name,import.meta.url)));
const data=read('app/v2/daggett-terrace.json');
const systems=read('app/data/systems.json');
const routes=read('app/data/routes.json').routes;

test('Daggett and Terrace public evidence keeps separate scopes, amounts and identities',async()=>{
  const baseline=emptyStore(data.snapshot,{records:[]});
  const store=await validateAndMigrate({...baseline,projects:data.projects,agreements:data.agreements,opportunities:data.opportunities},
    data.snapshot,systems.map(s=>s.id));
  const [capital,operations,terrace]=store.projects;
  const daggett=systems.find(s=>s.id==='CA3600086');
  assert.deepEqual([daggett.pop,daggett.conn],[795,196]);
  assert.deepEqual(capital.alternatives.map(a=>a.capex),[11038500,13989000,10086000,9443000,12391500]);
  assert(capital.alternatives.every(a=>a.opex===null));
  assert(lifecycle(capital.alternatives[0],.03,20).pv===null);
  assert.equal(routes[daggett.id].reason,'no receiving system within 3 miles');
  assert.equal(finance(capital,store.agreements).gap,11038500);
  assert.equal(finance(operations,store.agreements).unmatchedYear,337880);
  assert.equal(finance(terrace,store.agreements).gap,null);
  assert.deepEqual(store.opportunities.map(o=>o.amount),[16000000,34466327]);
  const candidates=scopeCandidates(store,systems,'base',2024,['feasibility','agreement','identified']);
  const result=await solvePortfolio(candidates,12000000);
  assert.deepEqual(result.ids,[capital.id]);
  assert.equal(result.cost,11038500);

  // Explicitly synthetic Terrace estimate, isolated from the public evidence packet.
  const synthetic=structuredClone(store);
  synthetic.projects.find(p=>p.id===terrace.id).cost={...capital.cost,base:9600000,scope:'Synthetic solver test only',source:'https://example.org/test'};
  const exercise=scopeCandidates(synthetic,systems,'base',2024,['feasibility','agreement','identified']);
  assert.deepEqual((await solvePortfolio(exercise,12000000,{objective:'population'})).ids,[terrace.id]);
  assert.deepEqual((await solvePortfolio(exercise,22000000,{objective:'population'})).ids,[capital.id,terrace.id]);
});
test('component quantities, reviewed escalation, loan schedule, and route profile arithmetic',()=>{
  const components=[{kind:'transmission',unit:'m',quantity:1000,unitCost:500},{kind:'permitting',unit:'lot',quantity:1,unitCost:11000}];
  assert.equal(componentTotal(components),511000);
  assert.throws(()=>componentTotal(components.map((c,i)=>({...c,primary:'test'+i}))),/exclusive/);
  const index={baseYear:2024,targetYear:2026,baseValue:100,targetValue:111,source:'https://example.org/index',reviewed:true,name:'Test index',version:'1',scope:'Synthetic transmission'};
  assert.equal(escalate(1000,{year:2024,currency:'USD'},index),1110);
  assert.throws(()=>escalate(1000,{year:2025,currency:'USD'},index),/basis/);
  const loan=loanSchedule(100000,.03,10,200);
  assert.equal(loan.rows.at(-1).outstanding,0);
  assert(Math.abs(loan.rows.reduce((sum,row)=>sum+row.principal,0)-100000)<.00001);
  assert(loan.monthlyPerAccount>0);
  const corridor=corridorMetrics({type:'LineString',coordinates:[[-116,34,10],[-116,34.01,30],[-116,34.02,20]]});
  assert(corridor.length>2200 && corridor.length<2240);
  assert.equal(corridor.climb,20);
  assert(corridor.maxSlope>1 && corridor.maxSlope<2);
  assert.equal(corridorMetrics({type:'LineString',coordinates:[[0,0],[0,.01]]}).maxSlope,null);
});
