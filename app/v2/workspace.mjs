import * as D from './domain.mjs';
import * as Storage from './storage.mjs';
import * as Imports from './imports.mjs';
import * as Pricing from './scope-pricing.mjs';
import * as GIS from './connections.mjs';
const $=s=>document.querySelector(s), el=(s)=>document.getElementById(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>n==null?'Unknown':Number(n).toLocaleString('en-US',{maximumFractionDigits:0});
const money=n=>n==null?'Unknown':Number(n).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
const short=n=>n==null?'Unknown':n>=1e9?'$'+(n/1e9).toFixed(2)+'B':n>=1e6?'$'+(n/1e6).toFixed(2)+'M':money(n);
const link=(u,label)=>D.safeURL(u)?'<a class="source" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>':'Unknown source';
const pill=(s,c='')=>'<span class="pill '+c+'">'+esc(s)+'</span>';
const status=s=>s.failing==null?pill('Unknown'):pill(s.failing?'Failing':'At risk',s.failing?'fail':'risk');
const metric=(label,value,sub='')=>'<div class="metric"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong><span>'+esc(sub)+'</span></div>';
const empty=s=>'<div class="empty">'+esc(s)+'</div>';
const notice=(s,c='')=>'<div class="notice '+c+'">'+esc(s)+'</div>';
const kv=rows=>'<dl class="kv">'+rows.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>';
const head=(title,sub,actions='')=>el('pagehead').innerHTML='<div class="pagehead"><div><h1>'+esc(title)+'</h1><p>'+esc(sub)+'</p></div><div class="actions">'+actions+'</div></div>';
const panel=(title,body,actions='')=>'<section class="panel"><div class="panelhead"><h2>'+esc(title)+'</h2>'+actions+'</div>'+body+'</section>';
const option=(v,label=v,sel='')=>'<option value="'+esc(v)+'" '+(v===sel?'selected':'')+'>'+esc(label)+'</option>';
const choose=(xs,sel)=>xs.map(x=>option(x,x,sel)).join('');
const tbl=(headers,rows)=>'<div class="datawrap"><table class="table"><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const fields=(label,name,type='text',value='',other='')=>'<label>'+esc(label)+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+other+'></label>';
const select=(label,name,options)=>'<label>'+esc(label)+'<select name="'+name+'">'+options+'</select></label>';
const textfield=(label,name,value='')=>'<label class="wide">'+esc(label)+'<textarea name="'+name+'">'+esc(value)+'</textarea></label>';
const sourceFields=()=>fields('Evidence URL (HTTPS)','source','url','','required')+fields('Evidence date','date','date',new Date().toISOString().slice(0,10),'required');
const reviewFields=()=>fields('Reviewer name','actor','text','','required maxlength="100"')+fields('Review rationale','rationale','text','','required maxlength="500"');
const np=(fd,k)=>fd.get(k)===''?NaN:Number(fd.get(k));
const nullableNumber=(fd,k)=>fd.get(k)===''?null:Number(fd.get(k));
let inventoryComparison;
const objectives={compliance:'Compliance priority',population:'Reported population coverage',equity:'Equity priority',efficiency:'Reported population per modeled gap',readiness:'Documentation readiness',custom:'Custom weights'};
let objective='compliance', portfolioConstraints='', minimum=0, solveTime=8;
let manifest,systems,summary,boundaries,counties,routes,gis,forecast,records,store,storageBlocked=false,systemById,geomIds;
let database,workspaceRecord,legacyBackups=[],baseSystems,baseBoundaries;
let selected='',projectId='',page='systems',filter={query:'',status:'all',county:'all',size:'all',order:'name',evidence:'all'},offset=0,compare=new Set(),tab='Overview',map,layer,mapViewport,worker,latestRun=null,runState='',runCase='base',runBudget=500000000,runYear=2026,runStages=D.STAGES.filter(x=>!['canceled','on hold','completion/monitoring'].includes(x)),savedReport='';
let toastTimer;
const NAV=[['Discover',[['overview','▦','Overview'],['systems','◉','Systems']]],['Plan',[['projects','▱','Projects'],['scenarios','⌗','Scenarios'],['legacy','◈','Legacy planner'],['connections','↔','Connections']]],['Deliver',[['funding','◫','Funding'],['reports','▤','Reports']]],['Context',[['data','◴','Data & methods'],['help','?','Help']]]];
function toast(m){el('toast').textContent=m;el('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el('toast').classList.remove('show'),4500);}
function activate(next){
  store=next;
  const isCalifornia=next.inventoryBase==='california';
  systems=[...(isCalifornia?baseSystems:[]),...next.registry.map(row=>({
    ...row,failing:null,eq:[],cost:null,lo:null,hi:null,dac:null,
    price:{method:'unknown',label:'Unknown',year:null,source:null},
  }))];
  boundaries={type:'FeatureCollection',features:[...(isCalifornia?baseBoundaries.features:[]),...next.geometry]};
  systemById=new Map(systems.map(s=>[s.id,s]));
  geomIds=new Set(boundaries.features.map(f=>f.properties.id));
  el('regionName').textContent=workspaceRecord?.name??'California';
}
async function save(next){
  if(storageBlocked)throw Error('Local storage is in recovery mode. Export the original and create a new workspace for recovery.');
  const previous=workspaceRecord;
  const checked=await Storage.validateAndMigrate(next,manifest.id,baseSystems.map(s=>s.id));
  const entry={...previous,store:checked};
  if(!next.scenarios.some(s=>s.scenarioHash===latestRun?.scenarioHash)&&worker){
    worker.terminate();worker=null;
  }
  workspaceRecord=await Storage.saveWorkspace(database,entry,previous.revision??null);
  activate(checked);
  el('saveStatus').textContent='Saved locally · '+new Date().toLocaleTimeString();
  if(latestRun)runState='stale';
}
async function edit(actor,action,target,rationale,fn){
  const next=structuredClone(store);
  const lookup=()=>next.projects.find(p=>p.id===target)||next.agreements.find(a=>a.id===target)||null;
  const before=structuredClone(lookup());fn(next);
  D.audit(next,actor,action,target,before,structuredClone(lookup()),rationale);
  await save(next);
}
function file(name,data,type='application/json'){const url=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function form(title,body,handler,button='Save',extra=''){const dlg=el('dialog');el('dialogContent').innerHTML='<div class="panelhead"><h2>'+esc(title)+'</h2><button type="button" id="closeDialog" aria-label="Close dialog">×</button></div><form class="pad stack" id="modalForm"><div class="forms">'+body+'</div>'+extra+'<div id="formError" role="alert"></div><div class="actions"><button type="submit" class="primary">'+esc(button)+'</button><button type="button" id="cancelDialog">Cancel</button></div></form>';el('closeDialog').onclick=el('cancelDialog').onclick=()=>dlg.close();el('modalForm').onsubmit=async e=>{e.preventDefault();const submit=e.target.querySelector('[type=submit]');submit.disabled=true;try{const outcome=await handler(new FormData(e.target));if(outcome!==false){dlg.close();render();toast('Saved locally');}}catch(err){el('formError').innerHTML=notice(err.message,'error');}finally{submit.disabled=false;}};if(!dlg.open)dlg.showModal();}
async function load(name){const res=await fetch('../data/'+name,{cache:'no-store'});if(!res.ok)throw Error('Missing '+name);const b=await res.arrayBuffer();const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');if(digest!==manifest.sha256[name])throw Error('Integrity mismatch: '+name);return JSON.parse(new TextDecoder().decode(b));}
async function init(){
  try{
    const res=await fetch('../data/snapshot.json');if(!res.ok)throw Error('Snapshot manifest unavailable');manifest=await res.json();
    [systems,summary,boundaries,counties,routes,gis,forecast]=await Promise.all(['systems.json','summary.json','boundaries.geojson','counties.geojson','routes.json','gis.json','forecast.json'].map(load));
    XylemLabels.apply(systems);
    const build = await fetch('../build.json', {cache:'no-store'}).then(r=>r.json());
    if (build.snapshot_id !== manifest.id) throw Error('Snapshot and build differ');
    await XylemPricing.verifyPolicy(build, async (name, expected) => {
      const response = await fetch('../'+name, {cache:'no-store'});
      if (!response.ok) throw Error('Missing '+name);
      const bytes = await response.arrayBuffer();
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), b=>b.toString(16).padStart(2,'0')).join('');
      if (digest !== expected) throw Error('Integrity mismatch: '+name);
      return JSON.parse(new TextDecoder().decode(bytes));
    });
    const fallback = forecast.metrics.fallback_at_risk_probability;
    const candidates = XylemFundingReview.prepare(systems, fallback, {mode:'effective'});
    const baseline = XylemFundingReview.prepare(systems, fallback, {mode:'blended'});
    const summarize = pool => XylemFundingReview.summarize(XylemFundingReview.choose(pool, 500e6, summary.defaults.small_reserve), []);
    inventoryComparison = [summarize(candidates), summarize(baseline)];
    systems = candidates.map(s => ({...s, lo:s.price.method === 'published-budget' ? null : s.lo, hi:s.price.method === 'published-budget' ? null : s.hi}));
    const r=await fetch('../funding-review-records.json');if(!r.ok)throw Error('Historical evidence records unavailable');const evidenceBytes=await r.arrayBuffer();const evidenceDigest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',evidenceBytes)),b=>b.toString(16).padStart(2,'0')).join('');if(evidenceDigest!=='ebd33b627acc5341183172c8dfe386dfa2ba4e190c135ecdb4df2fb9543bacc1')throw Error('Historical review source changed');records=JSON.parse(new TextDecoder().decode(evidenceBytes));
    baseSystems=systems;
    baseBoundaries=boundaries;
    const id=Storage.targetWorkspace(new URLSearchParams(location.search));
    const ids=baseSystems.map(s=>s.id);
    const fallbackStore=()=>Storage.validateAndMigrate(D.emptyStore(manifest.id,records),manifest.id,ids);
    try{
      database=await Storage.openDatabase();
      workspaceRecord=await Storage.getWorkspace(database,id);
      if(!workspaceRecord&&id!=='california')throw Error('Workspace ID not found.');
      if(!workspaceRecord){
        try{legacyBackups=Storage.legacyBackup(localStorage);}catch{}
        const current=legacyBackups.find(b=>b.key==='equiflow-v2:'+manifest.id);
        if(!current&&legacyBackups.length>1)throw Error('Multiple legacy workspaces require an explicit restore.');
        const backup=current??legacyBackups[0];
        const initial=backup?await Storage.validateAndMigrate(JSON.parse(backup.raw),manifest.id,ids):await fallbackStore();
        try{workspaceRecord=await Storage.saveWorkspace(database,{id,name:'California',store:initial},null);}
        catch(error){workspaceRecord=await Storage.getWorkspace(database,id);if(!workspaceRecord)throw error;}
      }
      const migrated=await Storage.validateAndMigrate(workspaceRecord.store,manifest.id,ids);
      if(workspaceRecord.store.version!==migrated.version||workspaceRecord.store.snapshotId!==manifest.id)
        workspaceRecord=await Storage.saveWorkspace(database,{...workspaceRecord,store:migrated},workspaceRecord.revision);
      activate(migrated);
    }catch(error){
      storageBlocked=true;
      activate(await fallbackStore());
      el('saveStatus').textContent='Workspace recovery · '+error.message;
    }
    try{const savedFilter=JSON.parse(localStorage.getItem('equiflow-filter:'+id)||'null');
      if(savedFilter&&typeof savedFilter.query==='string')Object.assign(filter,savedFilter);
    }catch{}
    el('workspaceSelect').onclick=workspaceMenu;
    el('snapshot').textContent='Snapshot · '+summary.snapshot;el('snapshot').title=manifest.id;
    try{if(localStorage.getItem('equiflow-rail')==='true')$('.shell').classList.add('compact');}catch{}
    el('collapse').onclick=()=>{const val=$('.shell').classList.toggle('compact');try{localStorage.setItem('equiflow-rail',val);}catch{}setTimeout(()=>map?.invalidateSize(),240);};
    el('command').onclick=command;document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();command();}});
    window.addEventListener('hashchange',render);render();
  }catch(e){el('view').innerHTML=notice('Unable to open workspace: '+e.message,'error')+'<p><a href="../index.html">Open classic planner</a></p>';}
}
function routeTo(p,id){location.hash=p+(id?'/'+encodeURIComponent(id):'');}
function render(){
  if(!store)return;
  if(map){mapViewport={center:map.getCenter(),zoom:map.getZoom()};map.remove();map=null;}
  el('view').onclick=null;const [p,id]=location.hash.slice(1).split('/');let decoded='';try{decoded=decodeURIComponent(id||'');}catch{}page=NAV.flatMap(g=>g[1]).some(x=>x[0]===p)?p:'systems';
  if(['systems','connections'].includes(page)&&id&&systemById.has(decoded))selected=decoded;
  if(page==='projects'&&id&&store.projects.some(p=>p.id===decoded))projectId=decoded;
  el('nav').innerHTML=NAV.map(([g,links])=>'<div class="navgroup">'+g+'</div>'+links.map(([id,icon,label])=>'<a class="navlink" href="#'+id+'" '+(page===id?'aria-current="page"':'')+' title="'+label+'"><span class="navicon" aria-hidden="true">'+icon+'</span><span class="label">'+label+'</span></a>').join('')).join('');
  ({overview,systems:showSystems,projects,scenarios,legacy,connections,funding,reports,data,help})[page]();
  if(storageBlocked)el('view').insertAdjacentHTML('afterbegin',notice('Local storage could not be validated. Editing is blocked to preserve the original workspace. Data & methods offers recovery export.','error'));
}
function command(){const d=el('dialog');el('dialogContent').innerHTML='<div class="panelhead"><h2>Search workspace</h2><button id="closeDialog" aria-label="Close">×</button></div><div class="pad stack"><input id="commandInput" type="search" aria-label="Search by system or project" placeholder="Enter name, county or PWSID"><div class="list scroll" id="commandResults"></div></div>';el('closeDialog').onclick=()=>d.close();const search=()=>{const q=el('commandInput').value.toLowerCase().trim();const hits=systems.filter(s=>[s.name,s.id,s.county].some(x=>String(x).toLowerCase().includes(q))).slice(0,12);const ps=store.projects.filter(p=>p.name.toLowerCase().includes(q)).slice(0,5);el('commandResults').innerHTML=hits.map(s=>'<button data-system="'+esc(s.id)+'">'+esc(s.name)+'<small>'+esc(s.id)+' · '+esc(s.county??'County unknown')+'</small></button>').join('')+ps.map(p=>'<button data-project="'+esc(p.id)+'">'+esc(p.name)+'<small>Project scope</small></button>').join('')||empty('No matching records');el('commandResults').onclick=e=>{const b=e.target.closest('button');if(!b)return;d.close();if(b.dataset.system){selected=b.dataset.system;filter.query='';filter.status='all';filter.county='all';filter.size='all';filter.evidence='all';offset=0;routeTo('systems',selected);if(location.hash==='#systems/'+selected)render();}else routeTo('projects',b.dataset.project);};};el('commandInput').oninput=search;if(!d.open)d.showModal();el('commandInput').focus();search();}
function overview(){head('Investment overview','California drinking-water needs · frozen decision-support inventory','<a class="btn" href="#systems">Open systems</a><a class="btn primary" href="#scenarios">Plan a portfolio</a>');
  const failing=systems.filter(s=>s.failing).length;el('view').innerHTML='<div class="stack"><div class="metrics">'+metric('Systems in planning inventory',num(systems.length),'Registry entries')+metric('Failing',num(failing),'Reported classification')+metric('At risk',num(systems.filter(s=>s.failing===false).length),'Reported classification')+metric('Status unknown',num(systems.filter(s=>s.failing==null).length),'Imported registry coverage')+metric('Reported population sum',num(systems.reduce((n,s)=>n+s.pop,0)),'Overlap not resolved')+metric('Local project scopes',num(store.projects.length),'Historical and user-entered')+'</div><div class="columns"><section class="panel"><div class="panelhead"><h2>System service areas</h2><a href="#systems">Explore inventory →</a></div>'+mapMarkup()+'</section><div class="stack">'+panel('Review queue','<div class="pad">'+(store.queue.length?store.queue.map(id=>'<div class="item"><a href="#systems/'+esc(id)+'">'+esc(systemById.get(id).name)+'</a><small> · '+esc(id)+'</small></div>').join(''):empty('No systems queued. Add a system from Discover.'))+'</div>')+panel('Snapshot coverage','<div class="pad stack">'+kv([['Source vintage',summary.snapshot],['Service boundaries',num(geomIds.size)+' / '+num(systems.length)],['Reviewed historical systems',num(records.records.length)],['Active local agreements',num(store.agreements.length)]])+notice('Funding evidence is not comprehensive. No match means unknown.','info')+'</div>')+'</div></div></div>';mountMap(systems,false);}
function mapMarkup(){return '<div class="mapframe"><div id="map" class="map" aria-label="Public service area map; equivalent list below"></div><div class="maplegend"><b>SAFER status</b><span><i class="legenddot fail"></i>Failing</span><span><i class="legenddot risk"></i>At risk</span><span><i class="legenddot sel"></i>Selected system</span></div></div><div class="mapcaption">CA public service-area boundaries · county outlines · offline cartography · polygons are approximate; no boundary = list only</div>';}
function mountMap(pool,interactive=true){
  try{
    map=L.map('map',{preferCanvas:true,scrollWheelZoom:false,attributionControl:true}).setView(mapViewport?.center||[37.15,-119.5],mapViewport?.zoom||6);
    L.geoJSON(counties,{interactive:false,style:{color:'#a4b7ab',weight:1,fillColor:'#d7e2d8',fillOpacity:.8}}).addTo(map);
    const ids=new Set(pool.map(s=>s.id));
    layer=L.geoJSON(boundaries,{filter:f=>ids.has(f.properties.id),style:f=>{const s=systemById.get(f.properties.id);const match=s.id===selected;return{color:match?'#166b65':s.failing?'#a52c36':'#965900',fillColor:match?'#55ac98':s.failing?'#c85a60':'#e4ae51',weight:match?3:1.4,dashArray:!match&&!s.failing?'4 3':null,fillOpacity:match?.65:.24};},onEachFeature:(f,l)=>{const s=systemById.get(f.properties.id);l.bindTooltip(esc(s.name)+' · '+esc(s.id));if(interactive)l.on('click',()=>pickSystem(s.id,false));}}).addTo(map);
    L.control.scale({imperial:true,metric:true}).addTo(map);map.attributionControl.addAttribution('CA State Water Resources Control Board · frozen EquiFlow snapshot');if(selected&&interactive)zoomSelected(false);
  }catch(e){el('map').innerHTML=empty('Map unavailable. Select systems in the table instead.');}
}
function zoomSelected(animate=true){if(!map||!layer)return;layer.eachLayer(l=>{if(l.feature.properties.id===selected&&l.getBounds().isValid())map.fitBounds(l.getBounds(),{maxZoom:12,padding:[30,30],animate:animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches,duration:.45});});}
function filtered(){const q=String(filter.query||'').toLowerCase().trim();return systems.filter(s=>(!q||[s.name,s.id,s.county,s.analytes].some(v=>String(v).toLowerCase().includes(q)))&&(filter.status==='all'||(filter.status==='unknown'?s.failing==null:(filter.status==='failing')===s.failing))&&(filter.county==='all'||s.county===filter.county)&&(filter.size==='all'||(s.conn!=null&&(filter.size==='small'?s.conn<=500:s.conn>500)))&&(filter.evidence==='all'||(filter.evidence==='recorded')===store.projects.some(p=>p.systems.includes(s.id)))).sort((a,b)=>filter.order==='population'?(b.pop??-1)-(a.pop??-1):filter.order==='cost'?(b.cost??-1)-(a.cost??-1):a.name.localeCompare(b.name));}
function showSystems(){head('System explorer','Discover reported needs, investigate a system and create reviewable project scopes.','<a class="btn" href="#legacy">3D / classic planner</a><button id="compareSystems">Compare ('+compare.size+')</button>');
  el('view').innerHTML='<div class="stack"><div class="metrics">'+metric('Reported systems',num(systems.length),workspaceRecord?.name??'California')+metric('Failing',num(systems.filter(s=>s.failing).length),'Reported status')+metric('Boundary coverage',num(geomIds.size),'of '+num(systems.length)+' systems')+metric('Evidence-linked systems',num(new Set(store.projects.flatMap(p=>p.systems)).size),'Local scope register')+'</div><div class="columns"><div class="stack"><section class="panel"><div class="toolbar"><label>Search inventory<input id="query" type="search" placeholder="Name, IDs, county…" value="'+esc(filter.query)+'"></label><label>Status<select id="status">'+option('all','All statuses',filter.status)+option('failing','Failing',filter.status)+option('risk','At risk',filter.status)+option('unknown','Unknown',filter.status)+'</select></label><label>County<select id="county">'+option('all','All counties',filter.county)+choose([...new Set(systems.map(s=>s.county).filter(Boolean))].sort(),filter.county)+'</select></label><button id="resetFilters">Reset</button></div>'+mapMarkup()+'</section><section class="panel"><div class="panelhead"><h2>Water systems <small id="resultCount"></small></h2><div class="actions"><button id="saveView">Save view</button><button id="loadView">Saved views</button><button id="queueSelected">Queue selected</button></div></div><div class="toolbar"><label>Size<select id="size">'+option('all','All sizes',filter.size)+option('small','≤ 500 connections',filter.size)+option('large','> 500 connections',filter.size)+'</select></label><label>Evidence<select id="evidence">'+option('all','All',filter.evidence)+option('recorded','Has scope',filter.evidence)+option('unknown','No scope recorded',filter.evidence)+'</select></label><label>Sort<select id="order">'+option('name','Name',filter.order)+option('population','Population',filter.order)+option('cost','Modeled cost',filter.order)+'</select></label></div><div id="systemTable"></div></section></div><section class="panel inspector" id="inspector"></section></div></div>';
  const pool=filtered();mountMap(pool);drawRows();drawInspector();
  for(const k of ['query','status','county','size','evidence','order'])el(k).addEventListener(k==='query'?'input':'change',e=>{filter[k]=e.target.value;offset=0;refreshFiltered();});
  el('resetFilters').onclick=()=>{filter={query:'',status:'all',county:'all',size:'all',order:'name',evidence:'all'};offset=0;render();};
  el('compareSystems').onclick=compareSystems;
  el('queueSelected').onclick=async()=>{const ids=compare.size?[...compare]:selected?[selected]:[];if(!ids.length)return toast('Select a system or check comparison rows first.');try{const next=structuredClone(store);next.queue=[...new Set([...next.queue,...ids])];await save(next);toast('Added to review queue');}catch(e){toast(e.message);}};
  el('saveView').onclick=()=>form('Save filter view',fields('View name','name','text','','required maxlength="80"'),async fd=>{const next=structuredClone(store);next.views.push({name:fd.get('name'),filter:{...filter}});await save(next);});
  el('loadView').onclick=()=>{if(!store.views.length)return toast('No saved views.');form('Open saved view',select('View','view',store.views.map((v,i)=>option(String(i),v.name)).join('')),fd=>{filter={...store.views[Number(fd.get('view'))].filter};offset=0;},'Open');};
}
function refreshFiltered(){
  try{localStorage.setItem('equiflow-filter:'+(workspaceRecord?.id??'california'),JSON.stringify(filter));}catch{}
  const pool=filtered();if(map){mapViewport={center:map.getCenter(),zoom:map.getZoom()};map.remove();map=null;}mountMap(pool,false); // retain camera; restore feature click
  if(layer)layer.eachLayer(l=>l.on('click',()=>pickSystem(l.feature.properties.id,false)));drawRows();}
function drawRows(){const pool=filtered(),count=pool.length;offset=Math.min(offset,Math.max(0,Math.floor((count-1)/25)*25));el('resultCount').textContent=' · '+num(count)+' of '+num(systems.length);
  const rows=pool.slice(offset,offset+25);el('systemTable').innerHTML='<div class="datawrap"><table class="table"><thead><tr><th>Compare</th><th>Water system / ID</th><th>County</th><th>Status</th><th>Population</th><th>Planning cost</th><th>Scope</th></tr></thead><tbody>'+rows.map(s=>'<tr class="'+(s.id===selected?'selected':'')+'"><td><input type="checkbox" aria-label="Compare '+esc(s.name)+'" data-check="'+esc(s.id)+'" '+(compare.has(s.id)?'checked':'')+'></td><td><button class="cell" data-pick="'+esc(s.id)+'">'+esc(s.name)+'</button><br><small>'+esc(s.id)+'</small></td><td>'+esc(s.county)+'</td><td>'+status(s)+'</td><td>'+num(s.pop)+'</td><td>'+short(s.cost)+'</td><td>'+num(store.projects.filter(p=>p.systems.includes(s.id)).length)+'</td></tr>').join('')+'</tbody></table></div>'+(count?'':'<div class="empty">No systems match the filters.</div>')+'<div class="pager"><small>'+num(count?offset+1:0)+'–'+num(Math.min(offset+25,count))+' of '+num(count)+' · '+num(pool.filter(s=>!geomIds.has(s.id)).length)+' without boundary</small><div class="actions"><button id="prev" '+(!offset?'disabled':'')+'>Previous</button><button id="next" '+(offset+25>=count?'disabled':'')+'>Next</button></div></div>';
  el('systemTable').onclick=e=>{const b=e.target.closest('[data-pick]');if(b)pickSystem(b.dataset.pick,true);};
  el('systemTable').onchange=e=>{const id=e.target.dataset.check;if(!id)return;if(e.target.checked&&compare.size>=4){e.target.checked=false;toast('Compare up to four systems.');return;}e.target.checked?compare.add(id):compare.delete(id);el('compareSystems').textContent='Compare ('+compare.size+')';};
  el('prev').onclick=()=>{offset-=25;drawRows();};el('next').onclick=()=>{offset+=25;drawRows();};
}
function pickSystem(id,zoom){selected=id;history.replaceState(null,'','#systems/'+encodeURIComponent(id));drawRows();drawInspector();if(layer){layer.setStyle(f=>{const s=systemById.get(f.properties.id);return{color:s.id===id?'#166b65':s.failing?'#a52c36':'#965900',fillColor:s.id===id?'#55ac98':s.failing?'#c85a60':'#e4ae51',weight:s.id===id?3:1.4,fillOpacity:s.id===id?.65:.24,dashArray:s.id!==id&&!s.failing?'4 3':null};});}if(zoom)zoomSelected();}
function drawInspector(){const s=systemById.get(selected);if(!s){el('inspector').innerHTML='<div class="panelhead"><h2>System dossier</h2></div>'+empty('Select a service area or table row to investigate its reported conditions.');return;}const ps=store.projects.filter(p=>p.systems.includes(s.id));let body='';
  if(tab==='Overview')body='<div class="metrics">'+metric('Reported population',num(s.pop),'Not deduplicated')+metric('Connections',num(s.conn),'Reported')+'</div>'+kv([['County',s.county],['Economic status',s.dac],['Planning cost',money(s.cost)],['Price basis',s.price.year?s.price.label+' · '+s.price.year+' USD':'Unknown'],['Provenance',s.sourceId?store.imports.find(r=>r.id===s.sourceId)?.source.publisher:'California SAFER snapshot'],['Illustrative range',s.lo==null?'Unknown':short(s.lo)+' – '+short(s.hi)],['Boundary',geomIds.has(s.id)?'Available':'Unknown'],['Snapshot',summary.snapshot]])+(s.price.source?link(s.price.source,'Price source'):s.sourceId?link(store.imports.find(r=>r.id===s.sourceId)?.source.url,'Registry source'):'')+notice('System-level planning estimate; not an engineering quote.','info');
  if(tab==='Compliance')body=kv([['Reported analytes',s.analytes||'Unknown']])+notice('Event-level compliance history is not in this snapshot. Absence of an analyte is not evidence of safe water.','info')+'<p>'+link('https://echo.epa.gov/tools/data-downloads/sdwis-download-summary','EPA SDWIS downloads')+'</p>';
  if(tab==='Equity')body=kv([['Economic classification',s.dac],['Reported bill',s.bill==null?'Unknown':money(s.bill)],['Available equity components',s.eq.filter(x=>x!==null).length+' / '+s.eq.length],['Mean available score',s.eq.some(x=>x!==null)?(s.eq.filter(x=>x!==null).reduce((a,b)=>a+b,0)/s.eq.filter(x=>x!==null).length).toFixed(3):'Unknown']])+notice('Legacy optimizer uses mean available components, median if all missing. See data & methods.','info');
  if(tab==='Projects'||tab==='Evidence')body=ps.length?ps.map(p=>'<div class="item"><a href="#projects/'+esc(p.id)+'">'+esc(p.name)+'</a><p>'+esc(p.note)+'</p>'+p.evidence.map(e=>link(e.url,e.label)+' '+pill(e.state)).join('<br>')+'</div>').join(''):empty('No local scope evidence; funding status unknown.');
  if(tab==='Context'){const rt=routes.routes[s.id];body=kv([['Route screening',rt?.viable?'Candidate exists':rt?.reason||'Not available'],['Hotspot statistic',gis.z[s.id]??'Unknown']])+notice('Context only. Receiver capacity and planning feasibility are not established.')+'<p><a href="#connections/'+esc(s.id)+'">Open connection screening</a></p>';}
  el('inspector').innerHTML='<div class="pad"><small>'+esc(s.id)+' · '+esc(s.county??'County unknown')+'</small><h2>'+esc(s.name)+'</h2>'+status(s)+' <span class="pill">'+esc(s.sourceId?'Imported registry':'Frozen '+summary.snapshot)+'</span></div><div class="tabs" role="group" aria-label="Dossier sections">'+['Overview','Compliance','Equity','Projects','Evidence','Context'].map(t=>'<button data-tab="'+t+'" aria-pressed="'+(tab===t)+'">'+t+'</button>').join('')+'</div><div class="pad stack">'+body+'<button class="primary" id="newFromSystem">Create project scope</button><button id="queueOne">Add to review queue</button></div>';
  el('inspector').onclick=e=>{if(e.target.dataset.tab){tab=e.target.dataset.tab;drawInspector();}};
  el('newFromSystem').onclick=()=>projectForm(s.id);el('queueOne').onclick=async()=>{try{const n=structuredClone(store);n.queue=[...new Set([...n.queue,s.id])];await save(n);toast('Added to review queue');}catch(e){toast(e.message);}};
}
function compareSystems(){const ss=[...compare].map(id=>systemById.get(id));if(ss.length<2)return toast('Check two to four rows for comparison.');const d=el('dialog');el('dialogContent').innerHTML='<div class="panelhead"><h2>Compare '+ss.length+' systems</h2><button id="closeDialog">Close</button></div><div class="pad">'+tbl(['Measure',...ss.map(s=>s.name)],[['PWSID',...ss.map(s=>esc(s.id))],['Status',...ss.map(status)],['Population',...ss.map(s=>num(s.pop))],['Connections',...ss.map(s=>num(s.conn))],['Planning cost',...ss.map(s=>money(s.cost))],['Price basis',...ss.map(s=>esc(s.price.label))],['Evidence scopes',...ss.map(s=>num(store.projects.filter(p=>p.systems.includes(s.id)).length))]])+'</div>';el('closeDialog').onclick=()=>d.close();d.showModal();}
let projectTab='Overview';
function projectForm(id){form('Create project scope',fields('Scope / project name','name','text','','required maxlength="200"')+fields('System IDs (comma-separated PWSIDs)','systems','text',id||'','required')+select('Need category','kind',choose(D.KINDS))+textfield('Scope notes','note')+reviewFields(),async fd=>{const p={id:D.uid(),name:fd.get('name').trim(),systems:fd.get('systems').split(',').map(s=>s.trim().toUpperCase()),kind:fd.get('kind'),stage:'identified',stageBasis:'User-entered draft',note:fd.get('note'),evidence:[],cost:null,alternatives:[],excluded:false,readiness:[],reviewedOn:null};await edit(fd.get('actor'),'create scope',p.id,fd.get('rationale'),n=>n.projects.push(p));projectId=p.id;routeTo('projects',p.id);});}
function projects(){head('Project workspace','Scope-level records, alternatives, financing and review.','<button class="primary" id="newProject">+ Add project</button>');const p=store.projects.find(p=>p.id===projectId)||store.projects[0];if(p)projectId=p.id;el('view').innerHTML='<div class="split"><section class="panel"><div class="panelhead"><h2>Project register <small>'+store.projects.length+'</small></h2></div><div class="pad"><input id="projectFilter" type="search" placeholder="Search scopes" aria-label="Search project register"></div><div id="projectList" class="list scroll"></div></section><section class="panel" id="projectDetail"></section></div>';
  function list(q=''){el('projectList').innerHTML=store.projects.filter(p=>[p.name,...p.systems,p.stage].join(' ').toLowerCase().includes(q.toLowerCase())).map(p=>'<button class="'+(p.id===projectId?'active':'')+'" data-project="'+esc(p.id)+'">'+esc(p.name)+'<small>'+esc(p.systems.join(', '))+' · '+esc(p.stage)+'</small></button>').join('')||empty('No matching scope.');}list();el('projectFilter').oninput=e=>list(e.target.value);el('projectList').onclick=e=>{const b=e.target.closest('[data-project]');if(b)routeTo('projects',b.dataset.project);};el('newProject').onclick=()=>projectForm(selected);if(p)drawProject(p);else el('projectDetail').innerHTML=empty('Create a scope from a system record.');}
function drawProject(p){const f=D.finance(p,store.agreements);let body='';const actions='<div class="actions"><button id="stageEdit">Review stage</button><button id="planningEdit">Portfolio constraints</button><button id="excludeEdit">'+(p.excluded?'Restore scope':'Track / exclude scope')+'</button></div>';
  if(projectTab==='Overview')body='<div class="metrics">'+metric('Scope cost',short(f.cost),'User-reviewed estimate')+metric('Committed financing',short(f.committed),'Reviewed scope and year match')+metric('Modeled remaining gap',short(f.gap),'Pending not subtracted')+'</div><div class="notice">'+esc(p.note||'No scope notes recorded.')+'</div><div class="stageflow">'+D.STAGES.map(s=>'<span class="'+(s===p.stage?'current':'')+'">'+esc(s)+'</span>').join('')+'</div>'+kv([['Stage basis',p.stageBasis||'Unknown'],['Last review',p.reviewedOn||'Unknown'],['Scope tracked',p.excluded?'Excluded from new scenario':'Eligible for screening'],['Related systems',p.systems.join(', ')],['Need category',p.kind]])+'<p>'+p.systems.map(id=>'<a href="#systems/'+esc(id)+'">'+esc(systemById.get(id).name)+'</a>').join('<br>')+'</p>';
  if(projectTab==='Funding')body=financeMarkup(p)+'<button class="primary" id="addAgreement">Record agreement / amendment</button>';
  if(projectTab==='Costs')body=(p.cost?kv([['Low',money(p.cost.low)],['Base',money(p.cost.base)],['High',money(p.cost.high)],['Price year',p.cost.year??'Unknown'],['Currency',p.cost.currency],['Method',Pricing.ESTIMATE_METHODS[p.cost.method]??'Previously reviewed scope estimate'],['Review',p.cost.reviewStatus??'Historical entry'],['Source date',p.cost.sourceDate??'Unknown'],['Scope',p.cost.scope??p.name],['Excluded components',p.cost.exclusions??'Unknown']])+link(p.cost.source,'Estimate source')+(p.cost.assumptions?notice(p.cost.assumptions):''):empty('No documented capital estimate.'))+'<button id="editCost" class="primary">Record cost estimate</button>';
  if(projectTab==='Alternatives')body=(p.alternatives.length?tbl(['Alternative','Capital','Annual O&M','Price year','Life','Source'],p.alternatives.map(a=>[esc(a.name),money(a.capex),money(a.opex),esc(a.year),a.life==null?'Unknown':esc(a.life)+' yr',link(a.source,'Evidence')])):empty('No documented options. Compare stand-alone, interim, physical connection or partnership as appropriate.'))+'<div class="actions"><button id="addAlt" class="primary">Add alternative</button><button id="compareAlt">Lifecycle comparison</button></div>';
  if(projectTab==='Evidence')body=(p.evidence.length?p.evidence.map(e=>'<div class="item">'+pill(e.state,e.state==='reviewed'?'good':'')+' <strong>'+esc(e.label)+'</strong><p>'+link(e.url,e.url)+'</p><small>Effective: '+esc(e.date||'Unknown')+'</small>'+(e.note?'<p>'+esc(e.note)+'</p>':'')+'</div>').join(''):empty('No scope evidence recorded.'))+'<button id="addEvidence" class="primary">Add evidence</button>';
  if(projectTab==='Readiness')body=notice('No eligibility or project approval is inferred. Record reviewer conclusions and sources in notes.','info')+(p.readiness.length?tbl(['Gate','State','Note'],p.readiness.map(r=>[esc(r.label),pill(r.state),esc(r.note)])):empty('No readiness checks yet.'))+'<button id="addGate" class="primary">Record readiness gate</button>';
  if(projectTab==='Outcomes')body=notice('Observed changes are not necessarily caused by this project.','info')+(p.outcomes?.length?tbl(['Measure','Baseline','Follow-up','Observed','Source'],p.outcomes.map(o=>[esc(o.measure),esc(o.baseline)+' '+esc(o.unit),esc(o.followup)+' '+esc(o.unit),esc(o.date),link(o.source,'Evidence')])):empty('No observed outcomes.'))+'<button id="addOutcome" class="primary">Record observation</button>';
  el('projectDetail').innerHTML='<div class="panelhead"><div><small>'+esc(p.id)+'</small><h2>'+esc(p.name)+'</h2><div class="actions">'+pill(p.stage,'info')+(p.excluded?pill('Tracked / excluded','risk'):'')+'</div></div>'+actions+'</div><div class="tabs">'+['Overview','Alternatives','Funding','Costs','Readiness','Evidence','Outcomes'].map(t=>'<button data-ptab="'+t+'" aria-pressed="'+(t===projectTab)+'">'+t+'</button>').join('')+'</div><div class="pad stack">'+body+'</div>';
  el('projectDetail').onclick=e=>{if(e.target.dataset.ptab){projectTab=e.target.dataset.ptab;drawProject(p);}};
  const update=(fd,action,cb)=>edit(fd.get('actor'),action,p.id,fd.get('rationale'),n=>cb(n.projects.find(x=>x.id===p.id)));
  el('stageEdit').onclick=()=>form('Review project stage',select('Stage','stage',choose(D.STAGES,p.stage))+sourceFields()+reviewFields(),async fd=>{await update(fd,'stage review',x=>{x.stage=fd.get('stage');x.stageBasis=fd.get('rationale');x.reviewedOn=fd.get('date');x.evidence.push({url:fd.get('source'),label:'Stage review',date:fd.get('date'),state:'reviewed',note:fd.get('rationale')});});});
  el('excludeEdit').onclick=()=>form(p.excluded?'Restore scope':'Exclude tracked scope',reviewFields(),fd=>update(fd,'scope exclusion review',x=>x.excluded=!x.excluded),'Confirm',notice('Only this scope changes. Other projects for its systems remain in the register.'));
  if(el('planningEdit'))el('planningEdit').onclick=()=>form('Portfolio constraints for this scope',
    fields('Prerequisite project IDs, comma separated','requires','text',(p.planning?.requires??[]).join(', '))+
    fields('Exclusive alternative groups, comma separated','groups','text',(p.planning?.exclusiveGroups??[]).join(', '))+
    fields('Reviewed eligible program IDs, comma separated','programs','text',(p.planning?.eligiblePrograms??[]).join(', '))+
    textfield('Annual gap schedule (JSON object, year to USD)', 'schedule', JSON.stringify(p.planning?.schedule??{},null,2))+
    reviewFields(),fd=>update(fd,'portfolio constraints',x=>{
      const ids=name=>fd.get(name).split(',').map(v=>v.trim()).filter(Boolean);
      x.planning={requires:ids('requires'),exclusiveGroups:ids('groups'),eligiblePrograms:ids('programs'),schedule:JSON.parse(fd.get('schedule'))};
    }));
  if(el('editCost'))el('editCost').onclick=()=>form('Document scope cost',
    select('Estimate method','method',Object.entries(Pricing.ESTIMATE_METHODS).map(([key,label])=>option(key,label,p.cost?.method)).join(''))+
    fields('Low USD, if documented','low','number',p.cost?.low??'','min="0" step="1"')+
    fields('Base USD (calculated for component estimates)','base','number',p.cost?.base??'','min="0" step="1"')+
    fields('High USD, if documented','high','number',p.cost?.high??'','min="0" step="1"')+
    fields('Price year if documented','year','number',p.cost?.year??'','min="1900" max="2200"')+
    fields('Source date','sourceDate','date',p.cost?.sourceDate??'')+
    fields('Estimate source URL','source','url',p.cost?.source??'','required')+
    fields('Included scope','scope','text',p.cost?.scope??p.name,'required maxlength="500"')+
    fields('Excluded components','exclusions','text',p.cost?.exclusions??'')+
    textfield('Assumptions and limitations','assumptions',p.cost?.assumptions??'')+
    select('Evidence review','estimateReview',choose(['reviewed','unverified'],p.cost?.reviewStatus))+
    '<details class="wide"><summary>Quantities and unit prices</summary>'+textfield('Components JSON (kind, unit, quantity, unitCost, optional primary)','components',JSON.stringify(p.cost?.components??[],null,2))+'</details>'+
    reviewFields(),fd=>update(fd,'cost estimate',x=>{
      const method=fd.get('method');
      const components=method==='components'?JSON.parse(fd.get('components')):[];
      x.cost={low:nullableNumber(fd,'low'),base:method==='components'?Pricing.componentTotal(components):nullableNumber(fd,'base'),
        high:nullableNumber(fd,'high'),year:nullableNumber(fd,'year'),currency:'USD',source:fd.get('source'),
        method,scope:fd.get('scope'),sourceDate:fd.get('sourceDate')||null,reviewStatus:fd.get('estimateReview'),
        exclusions:fd.get('exclusions')||null,assumptions:fd.get('assumptions'),components};
    }));
  if(el('addEvidence'))el('addEvidence').onclick=()=>form('Add evidence assertion',fields('Document / section / page','label','text','','required')+sourceFields()+textfield('Excerpt or assertion','note')+select('Review state','state',choose(['unverified','reviewed']))+reviewFields(),fd=>update(fd,'evidence added',x=>x.evidence.push({label:fd.get('label'),url:fd.get('source'),date:fd.get('date'),state:fd.get('state'),note:fd.get('note')})));
  if(el('addAgreement'))el('addAgreement').onclick=()=>agreementForm(p.id);
  if(el('addAlt'))el('addAlt').onclick=()=>form('Document alternative',
    fields('Option name','name','text','','required')+
    fields('Capital cost USD','capex','number','','required min="0" step="1"')+
    fields('Annual O&M USD','opex','number','','min="0" step="1"')+
    fields('Renewal USD','renewal','number','','min="0" step="1"')+
    fields('Renewal year after start (0 if none)','renewalYear','number','','min="0" max="100"')+
    fields('Salvage USD at analysis horizon','salvage','number','','min="0" step="1"')+
    fields('Service life years','life','number','','min="1" max="100"')+
    fields('Price year','year','number','','min="1900" max="2200"')+
    fields('Cost evidence URL','source','url','','required')+reviewFields(),fd=>update(fd,'alternative added',x=>{
      const costs=Object.fromEntries(['capex','opex','renewal','renewalYear','salvage','life','year'].map(key=>[key,nullableNumber(fd,key)]));
      x.alternatives.push({id:D.uid(),name:fd.get('name'),...costs,source:fd.get('source')});
    }));
  if(el('compareAlt'))el('compareAlt').onclick=()=>{if(!p.alternatives.length)return toast('Add a documented alternative first.');form('Compare lifecycle costs',fields('Real discount rate (%)','rate','number',3,'required min="0" max="100" step=".1"')+fields('Analysis horizon (years)','years','number',20,'required min="1" max="100"'),fd=>{const years=np(fd,'years'),rate=np(fd,'rate')/100;const vals=p.alternatives.map(a=>{try{let l=D.lifecycle(a,rate,years);return[esc(a.name),money(l.pv),money(l.annual),esc(a.year??'Unknown')];}catch(e){return[esc(a.name),esc(e.message),'Unknown',esc(a.year)];}});setTimeout(()=>{el('dialogContent').innerHTML='<div class="panelhead"><h2>Lifecycle analysis</h2><button id="closeDialog">Close</button></div><div class="pad">'+notice('Real USD; compare only equivalent service and price years. User-provided costs and assumptions.','info')+tbl(['Option','Present value','Annualized','Price year'],vals)+'</div>';el('closeDialog').onclick=()=>el('dialog').close();el('dialog').showModal();},0);},'Calculate');};
  if(el('addGate'))el('addGate').onclick=()=>form('Record readiness gate',fields('Gate (e.g. receiver consent)','label','text','','required')+select('Review state','state',choose(['unknown','reviewed','not met']))+textfield('Notes and evidence reference','note')+reviewFields(),fd=>update(fd,'readiness review',x=>x.readiness.push({label:fd.get('label'),state:fd.get('state'),note:fd.get('note')})));
  if(el('addOutcome'))el('addOutcome').onclick=()=>form('Record observed outcome',fields('Measure','measure','text','','required')+fields('Unit','unit','text','','required')+fields('Baseline','baseline','number','','required step="any"')+fields('Follow-up','followup','number','','required step="any"')+sourceFields()+reviewFields(),fd=>update(fd,'observed outcome',x=>(x.outcomes??=[]).push({measure:fd.get('measure'),unit:fd.get('unit'),baseline:np(fd,'baseline'),followup:np(fd,'followup'),date:fd.get('date'),source:fd.get('source')})));
}
function financeMarkup(p){const f=D.finance(p,store.agreements);return '<div class="metrics">'+metric('Committed',money(f.committed),'Reviewer-attested matching balance')+metric('Gap',money(f.gap),'Cost less committed')+metric('Loan principal',money(f.debt),'Committed debt')+'</div>'+(f.cost>0?'<div class="bar" role="img" aria-label="Committed share '+Math.min(100,Math.round(f.committed/f.cost*100))+' percent"><span style="width:'+Math.min(100,f.committed/f.cost*100)+'%"></span></div>':'')+kv([['Scope cost',money(f.cost)],['Matched ledger records',String(f.matchedRecords)],['Pending (not committed)',money(f.pending)],['Unreviewed',money(f.unreviewed)],['Year unmatched',money(f.unmatchedYear)],['Other unresolved',money(f.unknown)],['Over-committed',money(f.over)]])+notice('A zero recorded commitment is not proof that no financing exists. The modeled gap is conditional on the local ledger; independently verify completeness. Amendments replace balances; closed or withdrawn agreements require review.','info');}
function agreementForm(pid,existing=''){const a=store.agreements.find(a=>a.id===existing),r=a?.revisions.at(-1);form(a?'Record superseding agreement balance':'Record financing agreement',fields('Agreement stable ID','id','text',a?.id??'','required maxlength="100" '+(a?'readonly':''))+select('Assistance type','type',choose(D.TYPES,a?.type))+fields('Net agreement total (USD)','total','number',r?.total??'','required min="0" step="1"')+fields('Comparable price year, if documented','year','number',r?.year??'','min="1900" max="2200"')+select('Funding status','status',choose(D.FUNDS,r?.status))+select('Review state','reviewed',option('no','Unverified')+option('yes','Reviewed scope match'))+textfield('Scope allocations (one project ID, USD per line)','allocations',r?r.allocations.map(x=>x.projectId+', '+x.amount).join('\n'):pid?pid+', ': '')+sourceFields()+reviewFields(),async fd=>{const id=fd.get('id').trim();const parsed=String(fd.get('allocations')??'').split('\n').filter(s=>s.trim()).map(line=>{const [projectId,amount,...rest]=line.split(',');if(rest.length||!amount?.trim())throw Error('Each allocation needs project ID, whole USD.');return {projectId:projectId.trim(),amount:Number(amount.trim())};});const old=store.agreements.find(x=>x.id===id);if(!a&&store.agreements.some(x=>x.id.toUpperCase()===id.toUpperCase()))throw Error('Agreement ID already exists. Use its amendment action.');if(old&&fd.get('type')!==old.type)throw Error('Assistance type cannot change for an existing agreement.');if(old&&fd.get('date')<old.revisions.at(-1).date)throw Error('Revision date precedes current balance.');const revision={seq:(old?.revisions.length??0)+1,total:np(fd,'total'),year:nullableNumber(fd,'year'),currency:'USD',status:fd.get('status'),reviewed:fd.get('reviewed')==='yes',reviewer:fd.get('actor'),date:fd.get('date'),source:fd.get('source'),allocations:parsed};await edit(fd.get('actor'),'agreement balance review',id,fd.get('rationale'),n=>{const x=n.agreements.find(x=>x.id===id);x?x.revisions.push(revision):n.agreements.push({id,type:fd.get('type'),revisions:[revision]});});},'Save balance',notice('Enter net current agreement amount, not amendment delta. Allocations cannot exceed it. Verify all allocations before marking reviewed. Project IDs are shown in the register detail.'));
}
function scenarios(){head('Scenario lab','Compare a traceable local scope portfolio with the current statewide planning prices.','<a class="btn" href="#legacy">Legacy planner</a><button id="scopeCompare">Saved runs</button>');el('view').innerHTML='<div class="stack">'+notice('The worker runs a mixed-integer portfolio model. It screens out unknown gap costs, unresolved financing and competing scopes for the same system. Reported population can overlap across system IDs.','info')+'<div class="columns scenario-columns"><div class="stack">'+panel('Scope portfolio','<div class="pad stack" id="scopeResults"></div>')+panel('Statewide planning comparison','<div class="pad stack">'+notice('Calculated from the verified snapshot using the $500M default settings. Reported populations may overlap.','info')+tbl(['Price basis','Systems','Reported population','Planning cost'],inventoryComparison.map((result,i)=>[esc(i?'Current blended estimates':'Current effective prices'),num(result.systems),num(result.population),money(result.cost)]))+'<a class="btn primary" href="#legacy">Open classic planner</a><a href="../funding-review.html">Open funding review</a></div>')+'</div>'+panel('Run parameters','<form class="pad stack" id="runForm">'+fields('New financing budget (USD)','budget','number',runBudget,'required min="0" max="1000000000000" step="1"')+select('Cost case','case',choose(['low','base','high'],runCase))+fields('Price year','year','number',runYear,'required min="1900" max="2200"')+'<div><h3>Eligible stages</h3>'+D.STAGES.map(s=>'<label class="inline"><input type="checkbox" name="stage" value="'+esc(s)+'" '+(runStages.includes(s)?'checked':'')+'>'+esc(s)+'</label>').join('')+'</div>'+select('Objective','objective',Object.entries(objectives).map(([key,label])=>option(key,label,objective)).join(''))+
fields('Small-system minimum allocation (USD)','minimum','number',minimum,'min="0" max="1000000000000"')+
fields('Solver time limit (seconds)','time','number',solveTime,'min="1" max="60"')+
'<details><summary>Advanced constraints</summary>'+textfield('Portfolio settings JSON','constraints',portfolioConstraints)+
'<p class="muted">Optional keys are required, excluded, regionalMinimums, programs and weights. Programs need reviewed scope eligibility and an annual gap schedule.</p></details><p class="muted">Compliance weights reported failing population at 1 and at-risk population at 0.5. Missing status contributes no score to this objective.</p><button class="primary" type="submit">Run scope plan</button><button id="cancelRun" type="button" '+(worker?'':'disabled')+'>Cancel run</button><button id="lowHigh" type="button">Run low/base/high comparison</button><div id="runError" role="alert"></div></form>')+'</div></div>';
  drawScopeResults();
  const f=el('runForm');
  const remember=()=>{const fd=new FormData(f);runBudget=np(fd,'budget');runYear=np(fd,'year');
    runCase=fd.get('case');runStages=fd.getAll('stage');objective=fd.get('objective');
    minimum=np(fd,'minimum');solveTime=np(fd,'time');portfolioConstraints=fd.get('constraints');};
  f.oninput=()=>{remember();if(worker){worker.terminate();worker=null;}
    runState=latestRun?'stale':'';drawScopeResults();el('cancelRun').disabled=true;};
  f.onsubmit=e=>{e.preventDefault();remember();startRun(false);};
  el('cancelRun').onclick=()=>{worker?.terminate();worker=null;runState=latestRun?'stale':'canceled';
    drawScopeResults();el('cancelRun').disabled=true;};
  el('scopeCompare').onclick=compareRuns;
  el('lowHigh').onclick=()=>{if(!f.reportValidity()||worker)return;remember();startRun(true);};
}
function startRun(compareCases){
  if(worker)worker.terminate();
  let inputs,sensitivity;
  try{
    const advanced=JSON.parse(portfolioConstraints.trim()||'{}');
    if(!advanced||Array.isArray(advanced)||typeof advanced!=='object')throw Error('Portfolio settings must be a JSON object.');
    const {required=[],excluded=[],regionalMinimums={},programs=[],weights}=advanced;
    if(!Array.isArray(required)||!Array.isArray(excluded)||!Array.isArray(programs)||!regionalMinimums||typeof regionalMinimums!=='object')throw Error('Invalid advanced constraint settings.');
    const options={objective:objective==='custom'?(weights??null):objective,smallMinimum:minimum,timeLimit:solveTime,
      required,excluded,regionalMinimums,programs};
    const candidates=costCase=>D.scopeCandidates(store,systems,costCase,runYear,runStages);
    inputs={snapshotId:manifest.id,model:D.MODEL,costCase:runCase,priceYear:runYear,budget:runBudget,
      eligibleStages:[...runStages],options,candidates:candidates(runCase),
      scopeEvidence:store.projects.map(p=>({id:p.id,cost:p.cost,evidence:p.evidence,stage:p.stage,stageBasis:p.stageBasis,excluded:p.excluded})),
      agreementEvidence:store.agreements.map(a=>({id:a.id,type:a.type,revisions:a.revisions}))};
    if(compareCases)sensitivity=['low','base','high'].map(costCase=>({costCase,candidates:candidates(costCase)}));
  }catch(error){el('runError').textContent=error.message;return;}
  worker=new Worker('./worker.mjs',{type:'module'});
  const current=worker,id=D.uid(),previousState=runState;
  runState='running';drawScopeResults();el('cancelRun').disabled=false;el('runError').textContent='';
  function clean(){current.terminate();worker=null;if(page==='scenarios')el('cancelRun').disabled=true;}
  function fail(message){runState=latestRun?'stale':'error';if(page==='scenarios'){
    drawScopeResults();el('runError').innerHTML=notice(message,'error');}}
  worker.onmessage=event=>{
    if(worker!==current||event.data.id!==id)return;
    clean();
    if(event.data.error){fail(event.data.error);return;}
    if(event.data.results){runState=previousState;if(page==='scenarios'){drawScopeResults();showSensitivity(event.data.results);}return;}
    latestRun=event.data.receipt;runState='complete';drawScopeResults();
  };
  worker.onerror=()=>{if(worker!==current)return;clean();fail('Portfolio worker failed.');};
  worker.postMessage({id,inputs,sensitivity});
}
function showSensitivity(results){
  const d=el('dialog');
  el('dialogContent').innerHTML='<div class="panelhead"><h2>Deterministic cost sensitivity</h2><button id="closeDialog">Close</button></div><div class="pad">'+
    notice('Each case uses its documented amounts. Where a bound is missing, that scope is excluded from that case.','info')+
    tbl(['Case','Termination','Scopes','Gap allocated','Objective'],results.map(({costCase,result})=>
      [esc(costCase),esc(result.status),result.incumbent?num(result.ids.length):'Unknown',result.incumbent?money(result.cost):'Unknown',result.incumbent?num(result.score):'Unknown']))+'</div>';
  el('closeDialog').onclick=()=>d.close();d.showModal();
}
function drawScopeResults(){
  const target=el('scopeResults');if(!target)return;
  if(!latestRun){target.innerHTML=empty(runState==='running'?'Computing portfolio…':runState==='canceled'?'Run canceled.':'Run a plan after recording reviewed scope costs and financing.');return;}
  const {inputs,result,scenarioHash}=latestRun,chosen=new Set(result.ids);
  const hasSolution=result.incumbent!==false;
  const comparator=v=>v.status==='no feasible comparator'?'No feasible comparator':num(v.score);
  target.innerHTML=(runState==='complete'?'':notice(runState==='running'?'Computing new plan; prior result shown.':'Previous result is stale. Rerun before saving.'))+
    '<div class="metrics">'+metric('Modeled scopes',hasSolution?num(result.ids.length):'Unknown',result.status)+
    metric('New financing',hasSolution?money(result.cost):'Unknown','Budget '+money(inputs.budget))+
    metric('Objective score',hasSolution?num(result.score):'Unknown','Greedy '+comparator(result.greedy)+' · Policy '+comparator(result.policy??result.greedy))+
    metric('Reported population sum',hasSolution?num(result.population):'Unknown','Overlap across IDs unknown')+'</div>'+
    (result.gap==null?'':notice('Solver relative gap '+(100*result.gap).toPrecision(3)+'%.'))+
    ((result.unresolved??[]).length?notice(result.unresolved.join(' '),'error'):'')+
    '<div class="actions"><button id="saveRun" '+(runState==='complete'?'':'disabled')+' class="primary">Save run receipt</button><button id="downloadRun">Export JSON</button></div>'+
    '<small>Hash '+esc(scenarioHash.slice(0,16))+' · '+esc(inputs.costCase)+' case · '+esc(inputs.priceYear)+'</small>'+
    tbl(['Scope','Remaining gap','Decision'],inputs.candidates.map(c=>['<a href="#projects/'+esc(c.id)+'">'+esc(c.name)+'</a>',money(c.cost),
      chosen.has(c.id)?pill('Selected','good'):esc(c.reason||result.decisions?.[c.id]||'Outside the selected portfolio')]));
  el('saveRun').onclick=async()=>{try{const next=structuredClone(store);
    if(!next.scenarios.some(s=>s.scenarioHash===scenarioHash))next.scenarios.push({...latestRun,savedAt:D.now()});
    await save(next);runState='complete';drawScopeResults();toast('Run receipt saved');}catch(e){toast(e.message);}};
  el('downloadRun').onclick=()=>file('equiflow-scope-run.json',JSON.stringify(latestRun,null,2));
}
function compareRuns(){if(!store.scenarios.length)return toast('No saved scenario runs yet.');const d=el('dialog');const ss=store.scenarios.slice(-4);el('dialogContent').innerHTML='<div class="panelhead"><h2>Saved scenario comparison</h2><button id="closeDialog">Close</button></div><div class="pad">'+notice('Different price years, candidate data or constraints are not like-for-like. Inspect the saved receipts.','info')+tbl(['Measure',...ss.map(s=>s.scenarioHash.slice(0,8))],[['Budget',...ss.map(s=>money(s.inputs.budget))],['Case / year',...ss.map(s=>esc(s.inputs.costCase+' / '+s.inputs.priceYear))],['Selected scopes',...ss.map(s=>num(s.result.ids.length))],['New funds',...ss.map(s=>money(s.result.cost))],['Weighted score',...ss.map(s=>num(s.result.score))],['Selected IDs',...ss.map(s=>esc(s.result.ids.join(', ')))]] )+'</div>';el('closeDialog').onclick=()=>d.close();d.showModal();}
function legacy(){head('Legacy scenario planner','Statewide allocation with the existing 2D/3D map, sensitivity controls, exports and guide.','<a class="btn" href="../index.html">Open standalone ↗</a>');el('view').innerHTML='<section class="panel"><iframe class="frame" title="Original EquiFlow planner" src="../index.html"></iframe></section>';}
let routeSearch='', routeRadius=3;
function connections(){
  head('Connection workbench','Compare the frozen proximity screen and documented preliminary corridors.',
    '<a class="btn" href="../index.html">Open 3D planner</a><button id="addCorridor">Import corridor</button>');
  const available=systems.filter(s=>!routeSearch||[s.id,s.name].some(v=>v.toLowerCase().includes(routeSearch.toLowerCase())));
  const origin=systemById.get(selected)??available[0];
  if(origin)selected=origin.id;
  const baseline=origin&&routes.routes[origin.id];
  const reviewed=store.corridors.filter(r=>r.origin===origin?.id);
  const nearby=origin&&Number.isFinite(origin.lon)&&Number.isFinite(origin.lat)?systems
    .filter(s=>s.id!==origin.id&&Number.isFinite(s.lon)&&Number.isFinite(s.lat))
    .map(s=>({s,miles:GIS.distanceMeters([origin.lon,origin.lat],[s.lon,s.lat])/1609.344}))
    .filter(row=>row.miles<=routeRadius).sort((a,b)=>a.miles-b.miles).slice(0,20):[];
  el('view').innerHTML='<div class="stack"><div class="columns"><section class="panel">'+
    '<form class="toolbar" id="routeForm">'+
    fields('Find origin','q','search',routeSearch)+fields('Search radius (mi)','radius','number',routeRadius,'min="0.1" max="100" step="0.1" required')+
    '<button type="submit">Find systems</button></form><div class="toolbar"><label>Origin system<select id="routeOrigin">'+
    (origin&&!available.includes(origin)?option(origin.id,origin.name,origin.id):'')+
    available.map(s=>option(s.id,s.name+' · '+s.id,origin?.id)).join('')+'</select></label></div>'+
    mapMarkup()+'</section>'+panel('Screening evidence','<div class="pad stack">'+
    (origin?kv([['Origin',origin.name+' · '+origin.id],['Frozen baseline',baseline?.viable?baseline.receiver_name+' · '+baseline.route_mi+' modeled mi':baseline?.reason??'No baseline record'],
      ['Baseline planning cost',baseline?.viable?money(baseline.cost):'Unknown'],['Candidate radius',routeRadius+' mi']]):empty('Add or import a system to start.'))+
    notice('Proximity uses saved system points. Nearby entries may include failing systems. Capacity, consent, water rights, water quality, permitting, affordability and land access require separate evidence.')+
    (nearby.length?tbl(['Nearby system','Point distance'],nearby.map(({s,miles})=>[esc(s.name)+' · '+esc(s.id),miles.toFixed(2)+' mi'])):empty('No system points available within the current radius.'))+
    (origin?'<button id="connectionProject">Create project from origin</button>':'')+'</div>')+'</div>'+
    panel('Reviewed corridors',reviewed.length?
      tbl(['Corridor','Receiver','Length','Max grade','Ascent','Planning cost','Evidence'],reviewed.map(r=>{
        const metrics=GIS.corridorMetrics(r.geometry);
        return [esc(r.name),esc(r.receiver),metrics.miles.toFixed(2)+' mi',metrics.maxSlope==null?'Unknown':metrics.maxSlope.toFixed(1)+'%',
          metrics.climb==null?'Unknown':Math.round(metrics.climb)+' m',r.cost?money(r.cost.amount)+' · '+esc(r.cost.year)+' USD<br>'+link(r.cost.source,'Cost source'):'Unknown',
          link(r.source,'Corridor source')+'<br>'+esc(r.notes)+(r.elevationBasis?'<br>'+esc(r.elevationBasis):'')+
          (metrics.profile.length?'<br><button data-profile="'+esc(r.id)+'">Elevation profile</button>':'')];
      }))+'<div class="pad"><button id="exportCorridors">Export corridors as GeoJSON</button></div>':
      empty('Import a public or authorized preliminary LineString to compare route length and source notes.'))+'</div>';
  mountMap(origin?[origin,...nearby.map(row=>row.s)]:[],false);
  if(map&&reviewed.length){
    const lines=L.geoJSON(reviewed.map(GIS.corridorFeature),{style:(f)=>({weight:4,color:['#166b65','#6156a4','#a2571f'][reviewed.findIndex(r=>r.id===f.properties.id)%3]}),
      onEachFeature:(f,l)=>l.bindTooltip(esc(f.properties.name))}).addTo(map);
    if(lines.getBounds().isValid())map.fitBounds(lines.getBounds(),{maxZoom:13,padding:[24,24],animate:false});
  }else zoomSelected(false);
  el('routeForm').onsubmit=event=>{
    event.preventDefault();const values=new FormData(event.target);
    routeSearch=values.get('q').trim();routeRadius=np(values,'radius');
    const first=systems.find(s=>[s.id,s.name].some(v=>v.toLowerCase().includes(routeSearch.toLowerCase())));
    if(first)selected=first.id;
    render();
  };
  el('routeOrigin').onchange=e=>routeTo('connections',e.target.value);
  el('addCorridor').disabled=!origin;
  el('addCorridor').onclick=()=>corridorForm(origin);
  if(origin)el('connectionProject').onclick=()=>projectForm(origin.id);
  if(reviewed.length)el('exportCorridors').onclick=()=>file('equiflow-corridors.geojson',
    JSON.stringify({type:'FeatureCollection',features:reviewed.map(GIS.corridorFeature)},null,2),'application/geo+json');
  el('view').onclick=e=>{const route=reviewed.find(r=>r.id===e.target.dataset.profile);if(route)elevationProfile(route);};
}
function corridorForm(origin){
  form('Review preliminary corridor',
    fields('Name','name','text','','required maxlength="100"')+fields('Receiving system or utility ID','receiver','text','','required maxlength="100"')+
    '<label class="wide">GeoJSON LineString<input type="file" name="geojson" accept=".geojson,.json" required></label>'+
    fields('Corridor source URL','source','url','','required')+fields('Source date','date','date','','required')+
    fields('Elevation source, vertical datum and units in meters','elevation')+
    fields('Documented planning cost USD','amount','number','','min="0" step="1"')+
    fields('Cost price year','year','number','','min="1900" max="2200"')+fields('Cost source URL','costSource','url')+
    textfield('Reviewed notes, crossings, land constraints and license','note')+reviewFields(),async fd=>{
      const f=fd.get('geojson');
      if(!f?.size||f.size>1_000_000)throw Error('Choose a corridor GeoJSON file under 1 MB.');
      const file=JSON.parse(await f.text());
      const geometry=file.type==='Feature'?file.geometry:file;
      GIS.corridorMetrics(geometry);
      const amount=nullableNumber(fd,'amount');
      const route={id:D.uid(),name:fd.get('name'),receiver:fd.get('receiver'),origin:origin.id,geometry,
        elevationBasis:fd.get('elevation'),notes:fd.get('note'),source:fd.get('source'),date:fd.get('date'),
        cost:amount===null?null:{amount,year:nullableNumber(fd,'year'),source:fd.get('costSource')}};
      await edit(fd.get('actor'),'review corridor',route.id,fd.get('rationale'),next=>next.corridors.push(route));
    });
}
function elevationProfile(route){
  const {profile,maxSlope,climb,length}=GIS.corridorMetrics(route.geometry);
  const d=el('dialog');
  el('dialogContent').innerHTML='<div class="panelhead"><h2>'+esc(route.name)+'</h2><button id="closeDialog">Close</button></div><div class="pad stack">'+
    kv([['Elevation basis',route.elevationBasis],['Maximum segment grade',maxSlope.toFixed(1)+'%'],['Total ascent',Math.round(climb)+' m']])+
    '<canvas id="elevation" width="540" height="150" style="width:100%" role="img" aria-label="Elevation plotted against cumulative horizontal distance"></canvas>'+
    tbl(['Distance','Elevation'],profile.filter((_,i)=>i===0||i===profile.length-1||i%Math.ceil(profile.length/10)===0).map(([x,y])=>[(x/1000).toFixed(2)+' km',y.toFixed(1)+' m']))+'</div>';
  const points=profile.map(([,y])=>y);
  const min=Math.min(...points),span=Math.max(1,Math.max(...points)-min);
  const context=el('elevation').getContext('2d');
  context.strokeStyle='#166b65';context.lineWidth=3;context.beginPath();
  profile.forEach(([x,y],i)=>context[i?'lineTo':'moveTo'](15+510*x/length,135-120*(y-min)/span));
  context.stroke();
  el('closeDialog').onclick=()=>d.close();d.showModal();
}
const programs=[['California DWSRF','Drinking-water planning and infrastructure assistance','https://www.waterboards.ca.gov/drinking_water/services/funding/srf/pubs.html'],['EPA DWSRF','State-administered assistance process','https://www.epa.gov/dwsrf/how-drinking-water-state-revolving-fund-works'],['USDA Rural Development','Water and waste disposal loan and grant program','https://www.rd.usda.gov/programs-services/water-environmental-programs/water-waste-disposal-loan-grant-program-17'],['EPA RealWaterTA','Technical assistance referrals','https://www.epa.gov/water-infrastructure/real-water-technical-assistance-realwaterta-information']];
function funding(){head('Funding navigator','Reconcile executed financing separately from incomplete or pending applications.','<button id="recordBalance" class="primary">+ Record agreement</button>');el('view').innerHTML='<div class="stack">'+notice('Only reviewed executed/committed or disbursement-status scope allocations with comparable price year reduce remaining gaps. This is not a live opportunities or verified eligibility database.','info')+panel('Agreement ledger',store.agreements.length?tbl(['Agreement ID','Type','Net balance','Status','Review','Allocated','Effective','Action'],store.agreements.map(a=>{const r=a.revisions.at(-1);return[esc(a.id),esc(a.type),money(r.total),pill(r.status),pill(r.reviewed?'Reviewed':'Unverified',r.reviewed?'good':'risk'),money(r.allocations.reduce((n,x)=>n+x.amount,0)),(r.dateBasis?esc(r.date)+' · '+esc(r.dateBasis):esc(r.date))+' '+link(r.source,'Agreement evidence'),'<button data-amend="'+esc(a.id)+'">Amend</button>'];})):empty('No structured agreement balances entered. Historical notes are preserved in Projects and not treated as a verified ledger.'))+(store.opportunities.length?panel('Fundable-list evidence',tbl(['Project','Applicant','Listed estimate','Review','Source'],store.opportunities.map(o=>[
  '<a href="#projects/'+esc(o.projectId)+'">'+esc(o.id)+'</a>',esc(o.applicant),money(o.amount),pill(o.status),link(o.source,o.sourceDate)]))):'')+panel('Scope reconciliation',tbl(['Project','Price year','Cost','Committed','Pending','Gap'],store.projects.map(p=>{const f=D.finance(p,store.agreements);return['<a href="#projects/'+esc(p.id)+'">'+esc(p.name)+'</a>',esc(p.cost?.year??'Unknown'),money(f.cost),money(f.committed),money(f.pending),money(f.gap)];})))+panel('Official program sources','<div class="pad">'+programs.map(([name,desc,url])=>'<div class="item"><strong>'+esc(name)+'</strong><p>'+esc(desc)+' · eligibility and current terms unknown</p>'+link(url,'Official program source')+'</div>').join('')+'</div>')+'</div>';
  el('recordBalance').onclick=()=>agreementForm('');el('view').onclick=e=>{const a=e.target.closest('[data-amend]');if(a)agreementForm('',a.dataset.amend);};}
function reports(){head('Decision packets','Create a reproducible review packet from a saved scope scenario.','<button id="printReport">Print / PDF</button><button id="exportReport" class="primary">Export receipt</button>');const sc=store.scenarios.find(s=>s.scenarioHash===savedReport)||store.scenarios.at(-1);if(sc)savedReport=sc.scenarioHash;el('view').innerHTML='<div class="stack"><section class="panel no-print"><div class="toolbar"><label>Saved scenario<select id="reportRun">'+(store.scenarios.length?store.scenarios.map(s=>option(s.scenarioHash,s.scenarioHash.slice(0,12)+' · '+s.inputs.costCase+' · '+money(s.inputs.budget),savedReport)).join(''):option('','No saved runs'))+'</select></label><button id="reportCsv" '+(sc?'':'disabled')+'>CSV</button></div></section><article class="panel pad report" id="packet">'+(sc?packet(sc):empty('Save a run in Scenario lab, then return here to create a decision packet.'))+'</article></div>';el('reportRun').onchange=e=>{savedReport=e.target.value;render();};el('printReport').disabled=el('exportReport').disabled=!sc;el('printReport').onclick=()=>window.print();el('exportReport').onclick=()=>file('equiflow-decision-receipt.json',JSON.stringify(sc,null,2));el('reportCsv').onclick=()=>file('equiflow-scope-report.csv',[D.csvLine(['Snapshot','Scenario hash','Model','Cost case','Price year','Budget USD']),D.csvLine([sc.inputs.snapshotId,sc.scenarioHash,sc.model,sc.inputs.costCase,sc.inputs.priceYear,sc.inputs.budget]),D.csvLine(['Scope ID','Scope name','Remaining gap USD','Score','Selected','Reason']),...sc.inputs.candidates.map(c=>D.csvLine([c.id,c.name,c.cost,c.score,sc.result.ids.includes(c.id),c.reason||sc.result.decisions?.[c.id]||'']))].join('\r\n'),'text/csv');}
function scenarioStale(sc){
  if(sc.model!==D.MODEL||sc.inputs.snapshotId!==manifest.id)return true;
  const {costCase,priceYear,eligibleStages}=sc.inputs;
  return D.canonical(sc.inputs.candidates)!==D.canonical(D.scopeCandidates(store,systems,costCase,priceYear,eligibleStages));
}
function packet(sc){return '<h1>EquiFlow · Scope investment review</h1><p>Decision-support packet · '+esc(sc.savedAt||'Unsaved')+'</p>'+(scenarioStale(sc)?notice('Historical run. The workspace evidence or model has changed since it was saved.','info'):'')+notice('Modeled selections are not grants awarded, actual safe-water outcomes or validated engineering designs. The run records local inputs and a conservative overlap guard; actual beneficiary overlap remains unknown.')+'<h2>Scenario and results</h2>'+kv([['Scenario hash',sc.scenarioHash],['Snapshot',sc.inputs.snapshotId],['Solver',sc.model],['Status',sc.result.status],['Solver gap',sc.result.gap==null?'Unknown':(sc.result.gap*100).toPrecision(3)+'%'],['Budget',money(sc.inputs.budget)],['New financing allocated',money(sc.result.incumbent===false?null:sc.result.cost)],['Objective score',num(sc.result.incumbent===false?null:sc.result.score)],['Comparator score',num(sc.result.greedy.score)],['Population sum (not deduplicated)',num(sc.result.population)],['Cost case and price year',sc.inputs.costCase+' / '+sc.inputs.priceYear]])+'<h2>Selection and reconciliation</h2>'+tbl(['Scope','Gap','Committed','Pending','Decision'],sc.inputs.candidates.map(c=>[esc(c.name),money(c.cost),money(c.finance.committed),money(c.finance.pending),sc.result.ids.includes(c.id)?'Selected':esc(c.reason||sc.result.decisions?.[c.id]||'Not selected')]))+'<h2>Source evidence captured at run time</h2>'+((sc.inputs.scopeEvidence||[]).map(p=>'<div class="item"><strong>'+esc(p.id)+'</strong><p>'+esc(p.stageBasis||'Unknown stage basis')+'</p>'+(p.cost?link(p.cost.source,'Cost source')+' · '+esc(p.cost.year):'Unknown cost')+'<br>'+p.evidence.map(e=>link(e.url,e.label)+' '+pill(e.state)).join('<br>')+'</div>').join(''))+'<h2>Assumptions and verification</h2><ul><li>This run applies the budget, overlap guard and any program or annual constraints listed in its receipt.</li><li>The receipt specifies the selected objective. Reported population is a coverage proxy.</li><li>Pending financing never reduces scope gap. Confirm cost year, source and scope match with an authorized reviewer.</li><li>Legacy data snapshot '+esc(summary.snapshot)+'. '+link('https://data.ca.gov/dataset/safer-failing-and-at-risk-drinking-water-systems','California SAFER registry')+'</li><li>Review site feasibility, capacity, consent, eligibility and financing independently before action.</li></ul><h2>Reproducibility</h2><p>Result hash: <code>'+esc(sc.resultHash)+'</code>. Download the JSON receipt for exact inputs, constraints and results.</p>';}
function data(){head('Data & methods','Inspect immutable sources, coverage, local workspace and audit events.','<button id="exportWorkspace" class="primary">Export workspace</button><button id="importWorkspace">Import backup</button><button id="exportGeometry">GeoJSON</button><button id="mappedImport">Stage dataset</button><button id="defineSystem">Define system</button><button id="acceptanceCase">Daggett / Terrace case</button><button id="previewSRF">SRF preview</button>');el('view').innerHTML='<div class="stack">'+panel('Frozen source manifest','<div class="pad stack">'+kv([['Snapshot date',summary.snapshot],['Snapshot ID',manifest.id],['Feature policy',manifest.feature_policy],['System records',num(systems.length)],['Boundaries',num(geomIds.size)],['Historical review records',records.records.length]])+notice(manifest.limits,'info')+'</div>'+tbl(['Source file','SHA-256 (manifest)','Verification'],Object.entries(manifest.sha256).map(([k,v])=>[esc(k),'<code>'+esc(v.slice(0,18))+'…</code>',pill(['systems.json','summary.json','boundaries.geojson','counties.geojson','routes.json','gis.json','forecast.json'].includes(k)?'Checked in session':'Legacy manifest only', 'info')])))+panel('Public data sources','<div class="pad">'+[['CA SAFER','https://www.waterboards.ca.gov/drinking_water/certlic/drinkingwater/needs.html'],['EPA SDWIS ECHO','https://echo.epa.gov/tools/data-downloads/sdwis-download-summary'],['EPA SRF projects','https://sdwis.epa.gov/ords/sfdw_pub/r/sfdw/owsrf_public/reports'],['CA service boundaries','https://gispublic.waterboards.ca.gov/portalserver/rest/services/Drinking_Water/California_Drinking_Water_System_Area_Boundaries/MapServer'],['CA application tracker','https://public.waterboards.ca.gov/dfaAppSTAT/']].map(([label,url])=>'<div class="item">'+link(url,label)+'</div>').join('')+notice('Custom registries and service areas use explicit ID mappings. California risk and pricing apply to the frozen California inventory.','info')+'</div>')+panel('Imported source versions',store.imports.length?tbl(['Publisher','Version','Accepted','Rejected','Health','Action'],store.imports.map(r=>[(r.source.url?link(r.source.url,r.source.publisher):esc(r.source.publisher)),esc(r.source.publicationDate??'User-entered')+' · '+esc(r.source.sha256.slice(0,12)),num(r.accepted),num(r.rejected.length),esc(r.health),r.kind==='registry'&&r.source.url&&store.registry.some(row=>row.sourceId===r.id)?'<button data-refresh-source="'+esc(r.id)+'">Stage refresh</button>':''])):empty('No curated datasets committed.'))+panel('Local edit audit',store.audit.length?tbl(['Timestamp','Reviewer','Action','Target','Rationale'],store.audit.slice().reverse().map(e=>[esc(e.at),esc(e.actor),esc(e.action),esc(e.target),esc(e.rationale)])):empty('No local audit entries. Historical review notes are separately preserved.'))+'</div>';
  el('exportGeometry').onclick=()=>file('equiflow-service-areas.geojson',JSON.stringify({type:'FeatureCollection',snapshotId:manifest.id,features:boundaries.features},null,2),'application/geo+json');
  el('previewSRF').onclick=previewSRF;
  el('exportWorkspace').onclick=()=>{
    if(storageBlocked){
      const backups=legacyBackups.length?legacyBackups:workspaceRecord?[{key:workspaceRecord.id,raw:JSON.stringify(workspaceRecord.store)}]:[];
      for(const [i,backup] of backups.entries())file('equiflow-recovery-'+(i+1)+'.json',backup.raw);
      if(!backups.length)toast('No saved workspace bytes are accessible.');
      return;
    }
    file('equiflow-workspace.json',JSON.stringify(store,null,2));
  };
  el('importWorkspace').onclick=()=>workspaceForm(true);
  el('mappedImport').onclick=()=>importForm();
  el('view').onclick=e=>{const id=e.target.dataset.refreshSource;if(id)importForm(store.imports.find(r=>r.id===id));};
  el('defineSystem').onclick=systemForm;
  el('acceptanceCase').onclick=acceptanceCase;
}
function workspaceURL(id){
  const url=new URL(location.href);
  url.searchParams.set('workspace',id);url.hash='data';
  return url;
}
async function workspaceMenu(){
  try{
    const workspaces=database?await Storage.entries(database):[];
    const d=el('dialog');
    el('dialogContent').innerHTML='<div class="panelhead"><h2>Workspaces</h2><button id="closeDialog">Close</button></div><div class="pad stack">'+
      workspaces.map(w=>'<a class="btn" href="'+esc(workspaceURL(w.id))+'">'+esc(w.name)+'</a>').join('')+
      '<button id="newWorkspace">Create workspace</button><button id="restoreWorkspace">Restore a backup</button></div>';
    el('closeDialog').onclick=()=>d.close();
    el('newWorkspace').onclick=()=>workspaceForm(false);
    el('restoreWorkspace').onclick=()=>workspaceForm(true);
    d.showModal();
  }catch(error){toast(error.message);}
}
function workspaceForm(restore){
  form(restore?'Restore to a new workspace':'Create workspace',
    fields('Workspace name','name','text','','required maxlength="80"')+
    (restore?'<label class="wide">Workspace JSON<input type="file" name="backup" accept=".json,application/json" required></label>':
      select('Inventory','base',option('california','California snapshot')+option('custom','Start with a custom registry'))),async fd=>{
    if(!database)throw Error('IndexedDB is unavailable in this browser.');
    let data;
    if(restore){
      const backup=fd.get('backup');
      if(!backup?.size||backup.size>50_000_000)throw Error('Choose a workspace JSON backup under 50 MB.');
      data=JSON.parse(await backup.text());
    }else{
      data=D.emptyStore(manifest.id,fd.get('base')==='custom'?{records:[]}:records);
      data.inventoryBase=fd.get('base');
    }
    const name=fd.get('name').trim();
    if(!name)throw Error('Enter a workspace name.');
    const id=D.uid();
    const checked=await Storage.validateAndMigrate(data,manifest.id,baseSystems.map(s=>s.id));
    await Storage.saveWorkspace(database,{id,name,store:checked},null);
    location.assign(workspaceURL(id));
  },restore?'Validate and restore':'Create');
}

async function acceptanceCase(){
  try{
    const receipt=await fetch('build.json',{cache:'no-store'}).then(r=>r.json());
    const response=await fetch('daggett-terrace.json',{cache:'no-store'});
    if(!response.ok||receipt.snapshot_id!==manifest.id)throw Error('Case data unavailable for this snapshot.');
    const bytes=await response.arrayBuffer();
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
    if(receipt.sha256['daggett-terrace.json']!==digest)throw Error('Case evidence hash mismatch.');
    const evidence=JSON.parse(new TextDecoder().decode(bytes));
    if(evidence.snapshot!==manifest.id||evidence.schema!=='equiflow-acceptance-v1')throw Error('Case evidence is for a different snapshot.');
    form('Open Daggett and Terrace in a new workspace',
      fields('Workspace name','name','text','Daggett and Terrace','required maxlength="80"'),async fd=>{
        if(!database)throw Error('Local workspace storage is unavailable.');
        const next=D.emptyStore(manifest.id,{records:[]});
        next.projects=evidence.projects;next.agreements=evidence.agreements;next.opportunities=evidence.opportunities;
        D.audit(next,'EquiFlow public evidence','load acceptance case','case-daggett-capital',null,evidence.sources,'Create a workspace from the public-source case packet.');
        const checked=await Storage.validateAndMigrate(next,manifest.id,baseSystems.map(s=>s.id));
        const id=D.uid();
        await Storage.saveWorkspace(database,{id,name:fd.get('name').trim(),store:checked},null);
        const url=workspaceURL(id);
        url.hash='projects/case-daggett-capital';
        location.assign(url);
      },'Create case workspace',notice('Three scopes and two fundable-list entries. The operations agreement applies only to the separate operations scope.')+
        evidence.sources.map(source=>'<p>'+link(source.url,source.reference)+'</p>').join(''));
  }catch(error){toast(error.message);}
}
function importForm(previous){
  form(previous?'Upload registry refresh':'Upload dataset',
    select('Record type','kind',option('registry','System registry')+(previous?'':option('funding','Funding agreements')+option('geometry','GeoJSON service areas')))+
    '<label class="wide">CSV, staged XLSX JSON or GeoJSON<input type="file" name="dataset" accept=".csv,.json,.geojson" required></label>'+
    fields('Publisher','publisher','text',previous?.source.publisher??'','required maxlength="200"')+fields('Source URL','source','url',previous?.source.url??'','required')+
    fields('Publication date','publication','date','','required')+fields('Effective date if documented','effective','date')+fields('Publisher cadence if documented','cadence'),async fd=>{
    const f=fd.get('dataset'),kind=fd.get('kind');
    if(!f?.size||f.size>10_000_000)throw Error('Choose an input file under 10 MB.');
    const bytes=await f.arrayBuffer();
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
    const source={name:f.name,sha256:digest}, metadata={publisher:fd.get('publisher'),url:fd.get('source'),
      publicationDate:fd.get('publication'),effectiveDate:fd.get('effective')||null,cadence:fd.get('cadence')||null};
    if(!D.safeURL(metadata.url)||!D.validDate(metadata.publicationDate))throw Error('Enter a valid publication date and HTTPS source.');
    if(kind==='geometry'){
      const data=JSON.parse(text);
      form('Match GeoJSON service areas',fields('System ID property','id','text','id','required'),mf=>{
        const mapping={id:mf.get('id')};
        const staged=()=>Imports.stageGeometry(data,mapping.id,new Set(systemById.keys()),geomIds);
        reviewImport(source,kind,metadata,mapping,staged);
        return false;
      },'Review geometry');
      return false;
    }
    let table;
    if(f.name.toLowerCase().endsWith('.csv'))table=Imports.parseCSV(text);
    else{
      table=JSON.parse(text);
      if(table?.schema!=='equiflow-xlsx-table-v1'||!Array.isArray(table.headers)||!Array.isArray(table.rows)||
        table.rows.length>10000||!table.headers.every(h=>typeof h==='string'&&h.length>0)||
        new Set(table.headers).size!==table.headers.length||!table.rows.every(Array.isArray)||
        !/^[0-9a-f]{64}$/.test(table.sourceSha256))throw Error('Use a CSV or XLSX staging document from tools/v21_stage_xlsx.py.');
      metadata.workbookSha256=table.sourceSha256;
      metadata.worksheet=table.sheet;
    }
    const saved=previous?.mapping??store.imports.filter(r=>r.kind===kind).at(-1)?.mapping??{};
    form('Inspect and map '+num(table.rows.length)+' rows',
      Imports.MAPPABLE[kind].map(key=>select(key,key,option('','Choose a column')+
        choose(table.headers,saved[key]??key))).join(''),mf=>{
      const mapping=Object.fromEntries(Imports.MAPPABLE[kind].map(k=>[k,mf.get(k)]).filter(([,v])=>v));
      const staged=()=>previous?Imports.stageRegistryRefresh(table,mapping,store,new Set(systemById.keys()),previous):
        Imports.stageTable(table,mapping,kind,store,new Set(systemById.keys()));
      reviewImport(source,kind,metadata,mapping,staged,previous);
      return false;
    },'Validate and preview',tbl(table.headers,table.rows.slice(0,5).map(row=>row.map(esc))));
    return false;
  },'Inspect',notice('For XLSX, use tools/v21_stage_xlsx.py to extract an explicit worksheet. The upload stores data locally.'));
}
function reviewImport(source,kind,metadata,mapping,stage,previous){
  const staged=stage();
  const rows=staged.rows.map(r=>[esc(r.id??r.properties?.id),esc(r.name??r.scope??'Service area'),
    esc(r.projectId??'')]);
  const errors=staged.rejected.map(r=>[num(r.row),esc(r.id),esc(r.issue)]);
  form('Review import matches',reviewFields(),async fd=>{
    const current=stage();
    if(D.canonical(current)!==D.canonical(staged))throw Error('Workspace matches changed. Stage the import again.');
    const receipt=await Imports.importReceipt(source,kind,metadata,mapping,current);
    await edit(fd.get('actor'),'commit '+kind+' import',receipt.id,fd.get('rationale'),next=>
      previous?Imports.applyRegistryRefresh(next,current,receipt,previous,fd.get('actor')):
        Imports.applyImport(next,current,receipt,fd.get('actor')));
  },'Commit accepted rows',
  notice(num(rows.length)+' accepted · '+num(errors.length)+' quarantined. Uploaded financial rows remain unverified until reviewed in the agreement ledger.')+
  (rows.length?tbl(['Stable ID','Record','Matched project'],rows.slice(0,50)):'')+
  (errors.length?tbl(['Row','ID','Issue'],errors.slice(0,100)):'')+
  (staged.diff?kv(Object.entries(staged.diff).map(([key,ids])=>[key,num(ids.length)+(ids.length?' · '+ids.slice(0,10).join(', '):'')])):''));
}
function systemForm(){
  form('Define a local water system',
    fields('System ID','id','text','','required maxlength="100"')+fields('System name','name','text','','required maxlength="200"')+
    fields('Region or county','county')+fields('Reported population','population','number','','min="0" step="1"')+
    fields('Reported connections','connections','number','','min="0" step="1"')+reviewFields(),async fd=>{
      const headers=['id','name','county','population','connections'];
      const rows=[headers.map(h=>fd.get(h))];
      const mapping=Object.fromEntries(headers.map(h=>[h,h]));
      const staged=Imports.stageTable({headers,rows},mapping,'registry',store,new Set(systemById.keys()));
      if(!staged.rows.length)throw Error(staged.rejected[0].issue);
      const id=D.uid();
      const receipt={id,kind:'registry',mapping,accepted:1,rejected:[],health:'user-entered',
        committedAt:D.now(),source:{publisher:fd.get('actor'),url:null,publicationDate:null,
          sha256:await D.hash(staged.rows),schema:'user-defined-system-v1'}};
      await edit(fd.get('actor'),'define local system',staged.rows[0].id,fd.get('rationale'),next=>
        Imports.applyImport(next,staged,receipt,fd.get('actor')));
      routeTo('systems',staged.rows[0].id);
    });
}

function previewSRF(){form('Inspect SRF staging preview','<label class="wide">Preview JSON from tools/v2_srf_preview.py<input type="file" name="preview" accept=".json,application/json" required></label>',async fd=>{const f=fd.get('preview');if(!f||f.size>10_000_000)throw Error('Select a preview under 10 MB.');const v=JSON.parse(await f.text());if(v.schema!=='equiflow-srf-preview-v1'||!Array.isArray(v.rows)||v.rows.length>10000)throw Error('Invalid preview document.');const rows=v.rows.map(r=>{const id=String(r.systemId||'').toUpperCase();return[esc(r.agreementId),esc(r.scope),esc(id||'Missing'),systemById.has(id)?pill('Exact PWSID candidate','info'):pill('Review required','risk'),esc(r.amount),esc(r.status),esc(r.issue||'')];});setTimeout(()=>{el('dialogContent').innerHTML='<div class="panelhead"><h2>SRF import staging</h2><button id="closeDialog">Close</button></div><div class="pad stack">'+notice('Preview only. No award, project or review state has been created. Verify agreement identity, scope, currency, effective dates and revisions manually before recording the balance.')+kv([['Source digest',String(v.sha256||'Unknown')],['Rows',num(rows.length)],['Exact ID candidates',num(v.rows.filter(r=>systemById.has(String(r.systemId||'').toUpperCase())).length)]])+tbl(['Agreement','Scope','PWSID','Match','Amount (raw)','Status (raw)','Validation'],rows.slice(0,200))+'<small>Showing first '+Math.min(rows.length,200)+' rows. Full preview remains in the uploaded JSON.</small></div>';el('closeDialog').onclick=()=>el('dialog').close();el('dialog').showModal();},0);},'Preview',notice('Use the explicit header-mapping converter; the application does not assume a publisher schema.','info'));}
function help(){head('Workspace guide','A transparent workflow from screening to documented decisions.');el('view').innerHTML='<div class="panel pad report"><h2>Getting started</h2><ol><li>Find a system in Discover and inspect its reported data.</li><li>Create a project scope with correct related PWSIDs. Add evidence and reviewed scope-specific cost.</li><li>Record an agreement by stable ID, effective date, current net balance and allocations; amend it instead of creating a duplicate. Pending support is not committed.</li><li>Run a local scope scenario using eligible stages and a single comparable price year.</li><li>Save the receipt, compare it and export a report.</li></ol><h2>Classic mode</h2><p>The original full 2D/3D planner, funding review, uncertainty controls and guided walkthrough remain separate and unchanged.</p><a href="../index.html">Original planner</a> · <a href="../instructions.html">Original instructions</a><h2>Local-only editing</h2><p>Data stays in this browser’s local storage. Export backups. Do not enter private household or infrastructure security details. No account or permission layer is provided.</p><h2>Keyboard</h2><p>Tab to controls; Ctrl/Cmd+K opens search; Esc dismisses native dialogs. The system table is the accessible counterpart of the map.</p></div>';}
init();
