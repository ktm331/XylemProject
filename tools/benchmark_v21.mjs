import {performance} from 'node:perf_hooks';
import {solvePortfolio} from '../app/v2/portfolio.mjs';

const measurement = [];
for (const size of [100, 500, 1062, 2000]) {
  const candidates = Array.from({length:size}, (_,i)=>({
    id:'BENCH-'+i, systems:['QA-'+i], score:150+(i*47)%8100,
    population:250+(i*997)%9500, cost:120000+(i*982451653)%6200000,
    small:i%4===0, region:i%2?'North':'South',
  }));
  const start=performance.now();
  const budget=size*500000;
  const result=await solvePortfolio(candidates,budget,
    {timeLimit:5,smallMinimum:budget*.04,regionalMinimums:{North:budget*.1}});
  if(result.cost>budget||!['optimal','time limit'].includes(result.status))throw Error('Unexpected benchmark result.');
  measurement.push({candidates:size,elapsedMs:Math.round(performance.now()-start),
    status:result.status,incumbent:result.incumbent,gap:result.gap,selected:result.ids.length});
}
console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,
  note:'Synthetic workload, first case includes WebAssembly initialization',measurement},null,2));
