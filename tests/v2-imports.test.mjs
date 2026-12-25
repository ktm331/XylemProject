import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCSV,stageTable,stageGeometry,applyImport,importReceipt} from '../app/v2/imports.mjs';
import {validateAndMigrate} from '../app/v2/storage.mjs';
import {emptyStore, finance} from '../app/v2/domain.mjs';

const source={publisher:'Test source',url:'https://example.org/registry',publicationDate:'2026-10-03'};
const input={name:'test.csv',sha256:'a'.repeat(64)};
const project={id:'P1',name:'Test scope',systems:['CA0000001'],kind:'connection',
  stage:'identified',note:'Synthetic fixture',evidence:[],cost:null,alternatives:[],excluded:false,readiness:[]};

test('CSV inspection preserves escaped text and quarantines invalid IDs, counts and duplicates',async()=>{
  const table=parseCSV('\uFEFFID,Name,People,Connections\r\nUS001,"Water, ""US""",0,\r\nUS002,Good,12,3\r\nUS003,X,1,3\r\nUS003,Y,2,3\r\nUS004,Z,2.4,\r\nUS005,Q,2,3,extra');
  const mapping={id:'ID',name:'Name',population:'People',connections:'Connections'};
  const workspace=await validateAndMigrate(emptyStore('one',{records:[]}), 'one', []);
  const staged=stageTable(table,mapping,'registry',workspace,new Set());
  assert.equal(staged.rows.length,2);
  assert.equal(staged.rows[0].name,'Water, "US"');
  assert.equal(staged.rows[0].pop,0);
  assert.equal(staged.rows[0].conn,null);
  assert.equal(staged.rejected.length,4);
  const receipt=await importReceipt(input,'registry',source,mapping,staged);
  applyImport(workspace,staged,receipt,'QA');
  assert.equal((await validateAndMigrate(workspace,'two',[])).registry[1].id,'US002');
  assert.equal((await validateAndMigrate(workspace,'two',[])).migrations[0].from,'one');
  await assert.rejects(validateAndMigrate(workspace,'two',['US002']),/collision/);
  assert.throws(()=>applyImport(workspace,staged,receipt,'QA'),/already exist/);
  assert.throws(()=>parseCSV('Name,Name\nrow,other'));
  assert.throws(()=>parseCSV('Name,Other\n"Unclosed'));
});

test('financing files require exact project and PWSID match without auto-committing awards',async()=>{
  const headers=['agreementId','projectId','pwsid','amount','allocation','date','year','currency','type','status','scope'];
  const mapping=Object.fromEntries(headers.map(h=>[h,h]));
  const workspace=await validateAndMigrate(emptyStore('one',{records:[]}), 'one', ['CA0000001']);
  workspace.projects.push(project);
  const good=['G1','P1','CA0000001','150','50','2026-01-01','2026','USD','grant','executed/committed','Reviewed separately'];
  const rows=[good,['G2',...good.slice(1,5),'2026-02-30',...good.slice(6)],['G3','P999',...good.slice(2)]];
  const staged=stageTable({headers,rows},mapping,'funding',workspace,new Set(['CA0000001']));
  assert.equal(staged.rows.length,1);
  assert.equal(staged.rejected.length,2);
  const receipt=await importReceipt(input,'funding',source,mapping,staged);
  applyImport(workspace,staged,receipt,'QA');
  assert.equal(workspace.agreements[0].revisions[0].reviewed,false);
  assert.equal(finance(project,workspace.agreements).committed,0);
  await validateAndMigrate(workspace,'one',['CA0000001']);
});

test('GeoJSON rejects open rings, occupied IDs and unknown matches',()=>{
  const closed=[[-116,34],[-116,35],[-117,35],[-116,34]];
  const feature=(id,ring)=>({type:'Feature',properties:{PWSID:id},geometry:{type:'Polygon',coordinates:[ring]}});
  const result=stageGeometry({type:'FeatureCollection',features:[
    feature('CA01',closed),feature('CA02',closed.slice(1)),feature('CA01',closed),feature('CA99',closed),
  ]},'PWSID',new Set(['CA01','CA02']),new Set());
  assert.equal(result.rows[0].properties.id,'CA01');
  assert.deepEqual(result.rejected.map(r=>r.issue),['Invalid WGS84 polygon coordinates','Duplicate/existing service area','Unmatched system ID']);
});

test('a refresh preserves earlier imported records and refuses incomplete publication',async()=>{
  const {stageRegistryRefresh,applyRegistryRefresh}=await import('../app/v2/imports.mjs');
  const workspace=await validateAndMigrate(emptyStore('one',{records:[]}), 'one', []);
  const mapping={id:'ID',name:'Name',population:'Pop'};
  const initial=stageTable(parseCSV('ID,Name,Pop\nAB1,One,1\nAB2,Two,2'),mapping,'registry',workspace,new Set());
  const prior=await importReceipt(input,'registry',source,mapping,initial);
  applyImport(workspace,initial,prior,'QA');
  const existing=new Set(['AB1','AB2']);
  const partial=stageRegistryRefresh(parseCSV('ID,Name,Pop\nAB1,One,3'),mapping,workspace,existing,prior);
  assert.deepEqual(partial.diff.removed,['AB2']);
  assert.throws(()=>applyRegistryRefresh(workspace,partial,{},prior,'QA'),/last good/);
  const refresh=stageRegistryRefresh(parseCSV('ID,Name,Pop\nAB1,One,3\nAB2,Two,2\nAB3,Three,'),mapping,workspace,existing,prior);
  const receipt=await importReceipt({...input,sha256:'b'.repeat(64)},'registry',source,mapping,refresh);
  applyRegistryRefresh(workspace,refresh,receipt,prior,'QA');
  assert.equal(workspace.registry.find(r=>r.id==='AB1').pop,3);
  assert.equal(workspace.imports[0].acceptedRows.find(r=>r.id==='AB1').pop,1);
});
