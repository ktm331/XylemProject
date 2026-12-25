import {hash, validateStore} from './domain.mjs';
import {validateGeometry} from './imports.mjs';

const DB = 'equiflow-workspaces';
const SCHEMA = 1;
const COLLECTION = 'workspaces';
const MAIN = 'california';

function requestResult(request) {
  return new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

export async function openDatabase() {
  const req=indexedDB.open(DB,SCHEMA);
  req.onupgradeneeded=()=>req.result.createObjectStore(COLLECTION,{keyPath:'id'});
  req.onblocked=()=>console.error('Workspace storage upgrade awaits another open tab.');
  return requestResult(req);
}

export async function entries(db) {
  return requestResult(db.transaction(COLLECTION).objectStore(COLLECTION).getAll());
}

export async function getWorkspace(db,id) {
  return requestResult(db.transaction(COLLECTION).objectStore(COLLECTION).get(id));
}

export function saveWorkspace(db, entry, expected) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(COLLECTION,'readwrite',{durability:'strict'});
    const records=tx.objectStore(COLLECTION);
    const req=records.get(entry.id);
    let conflict=false;
    let saved;
    req.onsuccess=()=>{
      if ((req.result?.revision??null)!==expected) {
        conflict=true;
        tx.abort();
        return;
      }
      saved={...entry,revision:(expected??0)+1,updatedAt:new Date().toISOString()};
      records.put(saved);
    };
    tx.oncomplete=()=>resolve(saved);
    tx.onabort=()=>reject(Error(conflict
      ? 'This workspace changed in another tab. Reload to recover the latest saved version.'
      : 'The storage transaction failed. The previous workspace is still saved.'));
  });
}

export async function validateAndMigrate(raw, snapshotId, baseIds) {
  const s=structuredClone(raw);
  if(!s||![1,2].includes(s.version)||typeof s.snapshotId!=='string')throw Error('Unsupported workspace backup format.');
  s.version=2;
  s.inventoryBase??='california';
  s.registry??=[];
  s.geometry??=[];
  s.imports??=[];
  s.opportunities??=[];
  if(!['california','custom'].includes(s.inventoryBase)||!Array.isArray(s.registry)||!Array.isArray(s.geometry)||
    !Array.isArray(s.imports)||!Array.isArray(s.opportunities)||s.registry.length>10000||s.geometry.length>10000) {
    throw Error('Invalid workspace inventory format.');
  }
  const sourceIds=new Set(s.imports.map(source=>source.id));
  if(sourceIds.size!==s.imports.length)throw Error('Duplicate source version.');
  for(const row of s.registry){
    if(!/^[A-Z0-9][A-Z0-9_.-]{1,99}$/.test(row.id)||typeof row.name!=='string'||!row.name.trim()||row.name.length>200||
      ![row.pop,row.conn].every(n=>n===null||(Number.isSafeInteger(n)&&n>=0))||!sourceIds.has(row.sourceId))
      throw Error('Invalid imported registry row.');
  }
  const priorSnapshot=s.snapshotId;
  s.snapshotId=snapshotId;
  const ids=new Set(s.inventoryBase==='california'?baseIds:[]);
  for(const row of s.registry) {
    if(ids.has(row.id))throw Error('System collision while migrating '+row.id+'. Original workspace retained.');
    ids.add(row.id);
  }
  const featureIds=new Set();
  for(const feature of s.geometry){
    const id=feature?.properties?.id;
    if(!ids.has(id)||featureIds.has(id)||!sourceIds.has(feature.sourceId)||!validateGeometry(feature.geometry))
      throw Error('Invalid, duplicate or unmatched service area.');
    featureIds.add(id);
  }
  validateStore(s,ids,snapshotId);
  for(const receipt of s.scenarios) {
    if(await hash(receipt.inputs)!==receipt.scenarioHash||await hash(receipt.result)!==receipt.resultHash) {
      throw Error('Saved scenario receipt failed its hash check.');
    }
  }
  if(priorSnapshot!==snapshotId) {
    s.migrations=[...(s.migrations??[]),{from:priorSnapshot,to:snapshotId,at:new Date().toISOString()}];
  }
  return s;
}

export function legacyBackup(storage) {
  const prefix='equiflow-v2:';
  return Array.from({length:storage.length},(_,i)=>storage.key(i))
    .filter(key=>key?.startsWith(prefix)).map(key=>({key,raw:storage.getItem(key)}));
}

export function targetWorkspace(params) {
  return params.get('workspace')||MAIN;
}
