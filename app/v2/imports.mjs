import {hash,isMoney,safeURL,validDate,FUNDS,TYPES} from './domain.mjs';

const ID=/^[A-Z0-9][A-Z0-9_.-]{1,99}$/;
const integer=value=>/^\d+$/.test(value)?Number(value):null;

export const MAPPABLE={
  registry:['id','name','county','population','connections','region'],
  funding:['agreementId','projectId','pwsid','amount','allocation','date','year','currency','type','status','scope'],
};

export function parseCSV(source) {
  const rows=[];
  let row=[],value='',quoted=false,closed=false;
  const field=()=>{row.push(value);value='';closed=false;};
  const line=()=>{field();if(row.some(v=>v.trim()!==''))rows.push(row);row=[];};
  const input=source.replace(/^\uFEFF/,'');
  for(let i=0;i<input.length;i++){
    const c=input[i];
    if(quoted){
      if(c==='"'&&input[i+1]==='"'){value+='"';i++;}
      else if(c==='"'){quoted=false;closed=true;}
      else value+=c;
    }else if(c===',')field();
    else if(c==='\n'||c==='\r'){line();if(c==='\r'&&input[i+1]==='\n')i++;}
    else if(c==='"'&&!value&&!closed)quoted=true;
    else if(c==='"'||closed)throw Error('Malformed quoted field near record '+(rows.length+1)+'.');
    else value+=c;
  }
  if(quoted)throw Error('Unclosed quoted CSV field.');
  if(row.length||value||closed)line();
  const headers=rows.shift()?.map(v=>v.trim())??[];
  if(!headers.length||headers.some(v=>!v)||new Set(headers).size!==headers.length)throw Error('CSV column labels must be nonempty and unique.');
  if(rows.length>10000)throw Error('Import exceeds 10,000 records.');
  return {headers,rows};
}

export function validateGeometry(geometry) {
  if(!geometry||!['Polygon','MultiPolygon'].includes(geometry.type))return false;
  const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
  const validPoint=p=>Array.isArray(p)&&(p.length===2||p.length===3)&&p.every(Number.isFinite)
    &&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
  return Array.isArray(polygons)&&polygons.length>0&&polygons.every(polygon=>Array.isArray(polygon)&&polygon.length>0&&
    polygon.every(ring=>Array.isArray(ring)&&ring.length>=4&&ring.every(validPoint)&&
      ring[0].length===ring.at(-1).length&&ring[0].every((v,i)=>v===ring.at(-1)[i])&&
      new Set(ring.slice(0,-1).map(p=>p.slice(0,2).join(','))).size>=3));
}

export function stageGeometry(source, idColumn, knownIds, occupied) {
  if(source?.type!=='FeatureCollection'||!Array.isArray(source.features)||source.features.length>10000)
    throw Error('Expected a GeoJSON FeatureCollection of up to 10,000 features.');
  const seen=new Set(occupied);
  const rows=[],rejected=[];
  for(const [index,feature] of source.features.entries()){
    const id=String(feature?.properties?.[idColumn]??'').trim().toUpperCase();
    const issue=!knownIds.has(id)?'Unmatched system ID':seen.has(id)?'Duplicate/existing service area':
      feature?.type!=='Feature'||!validateGeometry(feature.geometry)?'Invalid WGS84 polygon coordinates':null;
    if(issue)rejected.push({row:index+1,id,issue});
    else {seen.add(id);rows.push({type:'Feature',properties:{id},geometry:feature.geometry});}
  }
  return {rows,rejected};
}

export function stageTable(table,mapping,kind,store,systemIds) {
  const allowed=MAPPABLE[kind];
  if(!allowed)throw Error('Unknown import record type.');
  const required=kind==='registry'?['id','name']:['agreementId','projectId','pwsid','amount','date','year','currency','type','status','scope'];
  if(required.some(key=>!mapping[key])||Object.entries(mapping).some(([key,header])=>!allowed.includes(key)||!table.headers.includes(header)))
    throw Error('Required columns are missing or mapping refers to an unknown column.');
  if(new Set(Object.values(mapping)).size!==Object.values(mapping).length)throw Error('Map each field to a distinct input column.');
  const indices=Object.fromEntries(Object.entries(mapping).map(([field,header])=>[field,table.headers.indexOf(header)]));
  const existing=new Set(kind==='registry'?systemIds:store.agreements.map(a=>a.id.toUpperCase()));
  const projects=new Map(store.projects.map(p=>[p.id,p]));
  const all=new Map();
  for(const raw of table.rows){
    const id=String(raw[indices[kind==='registry'?'id':'agreementId']]??'').trim().toUpperCase();
    all.set(id,(all.get(id)??0)+1);
  }
  const rows=[],rejected=[];
  for(const [index,raw] of table.rows.entries()){
    const read=key=>String(raw[indices[key]]??'').trim();
    const id=read(kind==='registry'?'id':'agreementId').toUpperCase();
    let issue=raw.includes('#UNRESOLVED_CELL')?'Unevaluated formula or workbook cell error':raw.length!==table.headers.length?'Column count differs from header':
      !ID.test(id)?'Missing or invalid stable ID':existing.has(id)||all.get(id)>1?'Duplicate/existing stable ID':null;
    if(kind==='registry'){
      const name=read('name'),pop=integer(read('population')),conn=integer(read('connections'));
      if(!issue&&(!name||name.length>200))issue='Missing or invalid system name';
      if(!issue&&['population','connections'].some(k=>read(k)&&!Number.isSafeInteger(integer(read(k)))))issue='Population and connections must be whole counts';
      if(!issue)rows.push({id,name,pop,conn,county:read('county')||null,region:read('region')||null});
    }else{
      const projectId=read('projectId'),pwsid=read('pwsid').toUpperCase(), total=integer(read('amount'));
      const allocation=read('allocation')?integer(read('allocation')):null;
      const date=read('date'),year=integer(read('year')),type=read('type'),status=read('status'),scope=read('scope');
      if(!issue&&!systemIds.has(pwsid))issue='Unmatched PWSID';
      if(!issue&&!projects.get(projectId)?.systems.includes(pwsid))issue='Review required: project and system do not match';
      if(!issue&&(!isMoney(total)||(read('allocation')&&(!isMoney(allocation)||allocation>total))))issue='Invalid whole-USD amount or allocation';
      if(!issue&&(read('currency')!=='USD'||!validDate(date)||year<1900||year>2200))issue='Invalid date, price year or currency';
      if(!issue&&(!TYPES.includes(type)||!FUNDS.includes(status)||!scope||scope.length>500))issue='Invalid status, assistance type or scope';
      if(!issue)rows.push({id,projectId,pwsid,total,allocation,date,year,type,status,scope});
    }
    if(issue)rejected.push({row:index+2,id,issue,values:raw.map(v=>String(v).slice(0,500))});
  }
  return {rows,rejected};
}

export async function importReceipt(file, kind, metadata, mapping, staged) {
  if(!safeURL(metadata.url)||!metadata.publisher.trim()||!validDate(metadata.publicationDate))throw Error('Provide a publisher, HTTPS source URL and publication date.');
  return {
    id:await hash([kind,file.sha256,mapping,metadata.url]),kind,mapping,
    source:{...metadata,filename:file.name,sha256:file.sha256,schema:'mapped-'+kind+'-v1'},
    committedAt:new Date().toISOString(),accepted:staged.rows.length,rejected:staged.rejected,acceptedRows:staged.rows,
    health:staged.rejected.length?'published with rejected rows':'published',
  };
}

export function applyImport(workspace, staged, receipt, actor) {
  if(workspace.imports.some(r=>r.id===receipt.id))throw Error('This source version and mapping already exist.');
  if(!staged.rows.length)throw Error('No valid rows to commit.');
  if(receipt.kind==='registry')workspace.registry.push(...staged.rows.map(row=>({...row,sourceId:receipt.id})));
  else if(receipt.kind==='geometry')workspace.geometry.push(...staged.rows.map(feature=>({...feature,sourceId:receipt.id})));
  else if(receipt.kind==='funding')workspace.agreements.push(...staged.rows.map(r=>({
    id:r.id,type:r.type,sourceId:receipt.id,scope:r.scope,revisions:[{
      seq:1,total:r.total,year:r.year,currency:'USD',status:r.status,reviewed:false,reviewer:actor,
      date:r.date,source:receipt.source.url,allocations:r.allocation==null?[]:[{projectId:r.projectId,amount:r.allocation}],
    }],
  })));
  else throw Error('Unknown import kind.');
  workspace.imports.push(receipt);
}

export function stageRegistryRefresh(table,mapping,store,systemIds,previous) {
  const active=store.registry.filter(row=>row.sourceId===previous.id);
  if(!active.length)throw Error('This version is no longer the active registry source.');
  const ownIds=new Set(active.map(r=>r.id));
  const staged=stageTable(table,mapping,'registry',store,new Set([...systemIds].filter(id=>!ownIds.has(id))));
  const first=new Map(active.map(r=>[r.id,r]));
  const next=new Map(staged.rows.map(r=>[r.id,r]));
  const removed=active.filter(r=>!next.has(r.id)).map(r=>r.id);
  const changed=staged.rows.filter(row=>first.has(row.id)&&
    ['name','pop','conn','county','region'].some(key=>row[key]!==first.get(row.id)[key])).map(r=>r.id);
  const added=staged.rows.filter(row=>!first.has(row.id)).map(r=>r.id);
  return {...staged,diff:{removed,changed,added}};
}

export function applyRegistryRefresh(workspace,staged,receipt,previous,actor) {
  if(staged.diff.removed.length||staged.rejected.length)throw Error('Refresh has missing or rejected rows. The last good version remains active.');
  const old=workspace.registry.filter(row=>row.sourceId===previous.id);
  if(!old.length)throw Error('The source version changed before commit.');
  workspace.registry=workspace.registry.filter(row=>row.sourceId!==previous.id);
  applyImport(workspace,staged,{...receipt,previousVersion:previous.id,diff:staged.diff},actor);
}
