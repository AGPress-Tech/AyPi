import { updateMoldMarkup,withMoldViewContinuity,mountMoldNavigation } from '../modules/mold-view-continuity';
import { renderMoldAnnualView } from '../modules/mold-annual-view';
import { renderMoldSheet } from '../modules/mold-sheet';
import { moldFields,moldMachines,moldPhases,moldWorkTypes,moldStates,moldPriorities,todayInRome,moldConclusionDate } from '../../../backend/src/modules/mold-management/model';
import { bindSortingHeaders,updateSortingBar } from '../modules/table-sorting';
import { sortByCriteria,type SortCriterion } from '../../main/modules/analysis-sorting';
import { continueTableOnScroll,appendTableHtml } from '../modules/table-scroll-loader';
import { installRememberedLogins,rememberSuccessfulLogin } from '../modules/remembered-login';
import { confirmDiscardChanges } from '../modules/confirm-discard';
import { installDialogFocusRecovery } from '../modules/dialog-focus-recovery';
const ipc=require('electron').ipcRenderer,$=(id:string)=>document.getElementById(id) as any;
const esc=(value:any)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const number=(n:any)=>n==null?'—':Number(n).toLocaleString('it-IT',{maximumFractionDigits:2}),date=(v:string)=>v?v.slice(0,10).split('-').reverse().join('/'):'—';
const typeLabel=(type:string)=>moldWorkTypes.find(([key])=>key===type)?.[1]||type,statusLabel=(value:string)=>({open:'Aperta',in_progress:'In lavorazione',closed:'Conclusa',cancelled:'Annullata'})[value]||value;
let state:any={entities:[],requests:[],times:[],totals:{},profiles:[],importIssues:[]},actor='',groups:Record<string,string[]>={},tab='registry',busy=false,detailId='',annual:any=null,baseline='',submit:((data:any)=>Promise<void>)|null=null;
let generation=0,backgroundLoading=false,backgroundError='';
const sorts:Record<string,SortCriterion[]>={entities:[{key:'code',direction:'asc'}],requests:[{key:'priorityRank',direction:'asc'}],times:[{key:'date',direction:'desc'}],issues:[],detailTimes:[{key:'date',direction:'desc'}],detailComponents:[{key:'code',direction:'asc'}],detailRequests:[{key:'priority',direction:'asc'}]};let registryRows:any[]=[];
installRememberedLogins();installDialogFocusRecovery();$('annualYear').value=todayInRome().slice(0,4);
const api=async(action:string,p:any={})=>{const result=await ipc.invoke('mold-request',{action,...p});if(!result.ok)throw Error(result.error||'Operazione non riuscita.');return result;};
async function work(run:()=>Promise<void>,error='status'){if(busy)return;busy=true;generation++;$(error).textContent='';$('workspace').setAttribute('aria-busy','true');$('save').disabled=true;try{await run();}catch(e){$(error).textContent=(e as Error).message;}finally{busy=false;$('workspace').setAttribute('aria-busy','false');$('save').disabled=false;}}
const target=(id:string)=>state.entities.find((e:any)=>e.id===id),request=(id:string)=>state.requests.find((r:any)=>r.id===id),active=(r:any)=>['open','in_progress'].includes(r.status);
const label=(item:any)=>item?(item.parentId?(target(item.parentId)?.code+' / '):'')+item.code:'—';
function collect(){const data:any={};for(const input of $('fields').querySelectorAll('[name]'))data[input.name]=input.type==='checkbox'?input.checked:input.value;return data;}
const dirty=()=>$('editDialog').open&&baseline!==JSON.stringify(collect());
async function closeEdit(){if(dirty()&&!await confirmDiscardChanges())return;$('editDialog').close();}
function field(name:string,title:string,value:any='',type='text',options:any[]=[],required=false){
 const control=type==='textarea'?`<textarea name="${esc(name)}">${esc(value)}</textarea>`:type==='select'?`<select name="${esc(name)}" ${required?'required':''}>${options.map(option=>{const [key,label]=Array.isArray(option)?option:[option,option];return `<option value="${esc(key)}" ${key===value?'selected':''}>${esc(label)}</option>`;}).join('')}</select>`:`<input name="${esc(name)}" type="${type}" value="${esc(value)}" ${required?'required':''} ${type==='number'?'min="0" step="any"':''}>`;
 return `<label class="${type==='textarea'?'wide':''}">${esc(title)}${required?' *':''}${control}</label>`;
}
function form(title:string,html:string,save:(data:any)=>Promise<void>,help=''){generation++;$('editNavigation').replaceChildren();$('editNavigation').hidden=true;$('editDialog').classList.remove('mold-sheet-edit');$('editTitle').textContent=title;$('fields').innerHTML=html;$('editHelp').textContent=help;$('editError').textContent='';submit=save;$('editDialog').showModal();baseline=JSON.stringify(collect());}
function entityOptions(){return [['','Seleziona codice'],...state.entities.filter((e:any)=>!e.archived&&!target(e.parentId)?.archived).map((e:any)=>[e.id,label(e)])];}
function dataFrom(values:any,onlySpecified=false){return Object.fromEntries(Object.entries(values).filter(([key,value])=>key.startsWith('data:')&&(!onlySpecified||value!=='')).map(([key,value])=>[key.slice(5),value]));}
function applySnapshot(next:any){
 if(JSON.stringify(state)===JSON.stringify(next))return;
 withMoldViewContinuity(()=>{state=next;render();if(detailId&&$('detailDialog').open)renderDetail();});
}
async function refresh(){
 applySnapshot(await api('list'));
 if(tab==='annual')await loadAnnual();
}
async function backgroundRefresh(){
 if(!actor||busy||backgroundLoading||$('editDialog').open)return;backgroundLoading=true;const version=generation,year=tab==='annual'?annual?.year:null;
 const canApply=()=>version===generation&&!busy&&!$('editDialog').open;
 try{const next=await api('list'),report=year?await api('annual-get',{year}):null;if(canApply()){applySnapshot(next);if(report&&tab==='annual'&&annual?.year===year){annual=report;renderAnnual();}if(backgroundError&&$('status').textContent===backgroundError)$('status').textContent='';backgroundError='';}}
 catch(error){if(canApply()){backgroundError=(error as Error).message;$('status').textContent=backgroundError;}}
 finally{backgroundLoading=false;}
}
const boundSorts=new WeakMap<HTMLTableElement,string>();
function bindStableSorting(host:HTMLTableElement,columns:any[],sort:SortCriterion[],change:(next:SortCriterion[])=>void){
 const key=JSON.stringify([columns,sort]);if(boundSorts.get(host)===key)return;
 bindSortingHeaders(host,columns,sort,change);updateSortingBar(host,columns,sort,change);boundSorts.set(host,key);
}
function retainedRows(items:any[],host:HTMLTableElement|null){
 const old=Array.from(host?.tBodies[0]?.rows||[]),ids=new Set(old.map(row=>row.dataset.id).filter(Boolean));
 return Math.min(items.length,Math.max(100,old.length,items.reduce((last,item,i)=>ids.has(item.id)?Math.max(last,i+1):last,0)));
}
function table(id:string,columns:{key:string;label:string}[],items:any[],row:(item:any)=>string){
 const host=$(id) as HTMLTableElement,scroll=host.closest<HTMLElement>('.table-scroll')!,position={top:scroll.scrollTop,left:scroll.scrollLeft};
 const sorted=sortByCriteria(items,sorts[id],(item,key)=>item[key]===''?null:item[key]);const initial=retainedRows(sorted,host);
 const append=(a:number,b:number)=>appendTableHtml(host,'<tbody>'+sorted.slice(a,b).map(row).join('')+'</tbody>');updateMoldMarkup(host.tBodies[0],sorted.length?sorted.slice(0,initial).map(row).join(''):`<tr><td colspan="${columns.length}">Nessun elemento.</td></tr>`);
 continueTableOnScroll({table:host,total:sorted.length,initial,batch:100,append});bindStableSorting(host,columns,sorts[id],next=>{sorts[id]=next;render();});scroll.scrollTop=position.top;scroll.scrollLeft=position.left;
}
function render(){withMoldViewContinuity(renderWorkspace);}
function renderWorkspace(){
 const open=state.requests.filter(active),flags=state.importIssues.length;$('pendingCount').textContent=String(open.length);$('pendingBanner').hidden=!open.length&&!flags;
 updateMoldMarkup($('pendingBanner'),`<strong>${open.length} lavorazioni da eseguire o completare${flags?' · '+flags+' schede da completare':''}</strong><button type="button" data-pending>Mostra richieste</button>${flags?'<button type="button" data-verifications>Dati da completare</button>':''}`);const pending=$('pendingBanner').querySelector('[data-pending]'),verify=$('pendingBanner').querySelector('[data-verifications]');if(pending)pending.onclick=()=>showTab('requests');if(verify)verify.onclick=()=>showTab('issues');
 const search=$('search').value.toLocaleLowerCase('it'),kind=$('entityKind').value;
 registryRows=state.entities.filter((e:any)=>(kind==='all'||(kind==='component'?!!e.parentId:!e.parentId))&&(!search||[label(e),...Object.values(e.data)].join(' ').toLocaleLowerCase('it').includes(search))).map((e:any)=>{const total=state.totals[e.id],ids=[e.id,...state.entities.filter((c:any)=>c.parentId===e.id).map((c:any)=>c.id)];return {...e,name:e.data.title||e.data.componentType||(e.parentId?'Componente':'Stampo'),customer:e.data.customer||'',material:e.data.material||'',state:e.data.state||'',pending:open.filter((r:any)=>ids.includes(r.entityId)).length,construction:total?.byType.construction||0,intervention:(total?.lifetime||0)-(total?.byType.construction||0),lifetime:total?.lifetime||0,folderPath:e.data.folderPath||''};}).filter((e:any)=>!$('onlyPending').checked||e.pending);
 $('count').textContent='Registro stampi \u00b7 '+registryRows.length+' elementi';
 table('entities',[['code','Codice'],['name','Stampo / componente'],['customer','Cliente'],['material','Materiale'],['state','Stato'],['pending','Richieste'],['construction','Costruzione · h'],['intervention','Interventi · h'],['lifetime','Vita complessiva · h'],['folderPath','Cartella documenti']].map(([key,label])=>({key,label})),registryRows,e=>`<tr data-kind="entity" data-id="${esc(e.id)}" tabindex="0"><td><button class="mold-link" data-detail="${esc(e.id)}">${esc(label(e))}</button></td><td>${esc(e.name)}</td><td>${esc(e.customer)}</td><td>${esc(e.material)}</td><td>${esc(e.state)}</td><td>${e.pending?`<span class="badge incomplete">${e.pending} aperte</span>`:'—'}</td><td>${number(e.construction)}</td><td>${number(e.intervention)}</td><td>${number(e.lifetime)}</td><td>${e.folderPath?`<button class="mold-link" data-folder-open="${esc(e.id)}" title="${esc(e.folderPath)}">Apri cartella</button>`:`<button class="mold-link" data-folder-link="${esc(e.id)}">Collega cartella</button>`}</td></tr>`);
 const reqSearch=$('requestSearch').value.toLowerCase(),rs=$('requestState').value;
 const reqs=state.requests.filter((r:any)=>(rs==='all'||(rs==='active'?active(r):r.status===rs))&&(!reqSearch||(label(target(r.entityId))+' '+r.notes).toLowerCase().includes(reqSearch))).map((r:any)=>({...r,code:target(r.entityId)?.code||'',parent:target(target(r.entityId)?.parentId)?.code||'',typeLabel:typeLabel(r.type),conclusion:moldConclusionDate(r.closedDate||'',r.closedAt),priorityRank:moldPriorities.includes(r.priority)?moldPriorities.indexOf(r.priority):3,solicits:0}));
 // Persistent solicitations are included by the notification endpoint regardless of the current UI session.
 for(const r of reqs)r.solicits=state.solicitCounts?.[r.id]||solicitCounts.get(r.id)||0;
 table('requests',[['code','Codice'],['parent','Stampo'],['typeLabel','Lavorazione'],['priorityRank','Priorità'],['status','Stato'],['notes','Segnalazione'],['solicits','Solleciti'],['createdBy','Segnalata da'],['conclusion','Conclusione']].map(([key,label])=>({key,label})),reqs,r=>`<tr data-kind="request" data-id="${esc(r.id)}" tabindex="0" class="${active(r)?'mold-request-open':''}"><td><button class="mold-link" data-detail="${esc(r.entityId)}">${esc(r.code)}</button></td><td>${esc(r.parent)}</td><td>${esc(r.typeLabel)}</td><td class="${r.priority==='Alta'?'mold-high':''}">${esc(r.priority)||'—'}</td><td>${statusLabel(r.status)}</td><td>${esc(r.notes)}</td><td>${r.solicits}</td><td>${esc(r.createdBy)}</td><td>${date(r.conclusion)}</td></tr>`);
 const ts=$('timeSearch').value.toLowerCase(),times=state.times.filter((t:any)=>!t.voided).map((t:any)=>({...t,code:label(target(t.entityId)),typeLabel:t.requestId?typeLabel(request(t.requestId)?.type||''):'Costruzione',phaseLabel:moldPhases.find(([key])=>key===t.phase)?.[1]||'—',clockLabel:t.clock==='operator'?'Operatore':t.clock==='machine'?'Macchina':'—'})).filter((t:any)=>!ts||[t.code,t.operator,t.notes].join(' ').toLowerCase().includes(ts));
 table('times',[['code','Codice'],['typeLabel','Tipo lavoro'],['phaseLabel','Fase'],['clockLabel','Tipo ore'],['hours','Ore'],['date','Data lavoro'],['operator','Operatore'],['notes','Note']].map(([key,label])=>({key,label})),times,t=>`<tr data-kind="time" data-id="${esc(t.id)}" tabindex="0"><td>${esc(t.code)}</td><td>${esc(t.typeLabel)}${t.scope==='equipment'?' · attrezzature':''}</td><td>${esc(t.phaseLabel)}</td><td>${esc(t.clockLabel)}</td><td>${number(t.hours)}</td><td>${date(t.date)}</td><td>${esc(t.operator)}</td><td>${esc(t.notes)}</td></tr>`);
 table('issues',[{key:'code',label:'Codice'},{key:'description',label:'Da completare'}],state.importIssues.map((i:any)=>({...i,description:i.type==='flags'?'Segnalazioni da assegnare a stampo e componenti.':i.type==='operation'?'Intervento da associare a un codice esistente.':'Dati della scheda da confrontare.'})),i=>`<tr data-issue="${esc(i.id)}" tabindex="0"><td>${esc(i.code)}</td><td>${esc(i.description)}</td></tr>`);
}
const solicitCounts=new Map<string,number>();
function showTab(next:string){tab=next;for(const view of document.querySelectorAll<HTMLElement>('[data-view]'))view.hidden=view.dataset.view!==tab;for(const button of document.querySelectorAll('[data-tab]'))button.setAttribute('aria-pressed',String((button as HTMLElement).dataset.tab===tab));if(tab==='annual')void work(loadAnnual);}
function editEntity(item:any={},parentId=''){
 const parent=target(item.parentId||parentId),entity={...item,parentId:item.parentId||parentId};
 form(item.id?'Modifica '+label(item):parentId?'Nuovo componente di '+label(parent):'Nuovo stampo',renderMoldSheet({item:entity,entries:state.times,edit:true,field,parentCode:parent?.code}),async values=>{
  if(!state.capabilities?.progressiveSheet)throw Error('Aggiornare il backend AyPi per salvare la nuova scheda tecnica e le ore di sviluppo.');
  if(values['data:folderPath']&&!state.capabilities?.moldFolders)throw Error('Aggiornare il backend AyPi per collegare le cartelle degli stampi.');
  if(values.constructionClosedDate&&!state.capabilities?.liveAnnual)throw Error('Aggiornare il backend AyPi per impostare la data di conclusione dalla scheda.');
  const constructionEntries=moldPhases.filter(([phase])=>values['hours:'+phase]!==undefined&&values['hours:'+phase]!=='').map(([phase])=>({phase,hours:values['hours:'+phase],date:values.hoursDate||values['data:createdDate']||todayInRome(),clock:values.hoursClock||''}));
  await api('entities',{item:{...item,parentId:entity.parentId,code:values.code,constructionClosedDate:values.constructionClosedDate||undefined,constructionEntries,data:{...dataFrom(values),arms:Object.fromEntries(['1','2','3','4'].map(n=>[n,values['arm:'+n]])),machines:{...item.data?.machines,...Object.fromEntries(moldMachines.slice(0,5).map(m=>[m,values['machine:'+m]]))}}}});
 });
 $('editDialog').classList.add('mold-sheet-edit');mountMoldNavigation($('fields'),$('editNavigation'));
}
function editRequest(item:any={},entityId=''){
 form(item.id?'Modifica segnalazione':'Segnala lavorazione',field('entityId','Codice stampo / componente',item.entityId||entityId,'select',entityOptions(),true)+field('type','Lavorazione',item.type||'modification','select',moldWorkTypes.filter(([key])=>key!=='construction').map(x=>[...x]))+field('priority','Priorità',item.priority||'','select',['',...moldPriorities])+field('notes','Segnalazione',item.notes||'','textarea'),async values=>{await api('requests',{item:{...item,...values}});},'Lo stesso stampo o componente può avere più richieste aperte. Ogni richiesta mantiene separate lavorazioni, ore e conclusione.');
 if(item.id){$('fields').querySelector('[name=entityId]').disabled=true;$('fields').querySelector('[name=type]').disabled=true;}
}
function editTime(item:any={},entityId='',requestId=''){
 const r=request(item.requestId||requestId),id=item.entityId||r?.entityId||entityId;
 form(item.id?'Modifica registrazione ore':r?'Ore intervento · '+typeLabel(r.type):'Ore costruzione',field('entityId','Codice stampo / componente',id,'select',entityOptions(),true)+field('phase','Fase',item.phase||'','select',[['','Non specificata'],...moldPhases.map(x=>[...x])])+field('clock','Tipo ore',item.clock||'','select',[['','Non specificato'],['operator','Operatore'],['machine','Macchina']])+field('hours','Ore',item.hours??'','number')+field('date','Data lavoro',item.date??todayInRome(),'date')+field('scope','Ambito',item.scope||'mold','select',[['mold','Stampo / componente'],['equipment','Attrezzature generali dello stampo']])+field('notes','Note',item.notes||'','textarea'),async values=>{await api('times',{item:{...item,...values,requestId:item.requestId||requestId}});},'Operatore: '+(item.operator||actor)+'. Le ore dell’intervento appartengono all’anno della sua conclusione.');
 if(item.id)$('fields').querySelector('[name=entityId]').disabled=true;
}
function closeWork(item:any,status='closed'){
 form(status==='closed'?'Concludi '+label(target(item.entityId)):'Annulla richiesta',field('date','Data conclusione',todayInRome(),'date')+field('notes','Note finali','','textarea')+(status==='closed'?'<div class="mold-fields-section">Aggiorna la scheda (solo i valori compilati)</div>'+moldFields.filter(([key])=>['material','rawWeight','rawSize','finishedWeight','finishedSize','state','thermal','notes'].includes(key)).map(([key,title,type])=>field('data:'+key,title,'',type==='state'?'select':type,type==='state'?['',...moldStates]:[])).join(''):''),async values=>{await api('request-close',{item:{...item,status,date:values.date,notes:values.notes,changes:dataFrom(values,true)}});},'Lascia vuoti i dati che devono rimanere invariati. Nessuna approvazione aggiuntiva.');
}
function construction(item:any){const operation=item.constructionStatus==='closed'?'reopen':'close';form(operation==='close'?'Concludi costruzione · '+label(item):'Riapri costruzione · '+label(item),operation==='close'?field('date','Data conclusione',todayInRome(),'date'):'<p>Le ore già registrate rimangono conservate.</p>',async values=>{await api('construction',{item:{...item,operation,date:values.date||''}});});}
async function linkFolder(id:string){
 if(!state.capabilities?.moldFolders)throw Error('Aggiornare il backend AyPi per collegare le cartelle degli stampi.');
 const item=target(id);if(!item)throw Error('Stampo non trovato.');
 const selected=await api('choose-folder',{path:item.data.folderPath||''});if(selected.canceled)return;
 await api('entities',{item:{id:item.id,revision:item.revision,code:item.code,data:{folderPath:selected.path}}});await refresh();
}
async function command(action:string,id:string,kind='entity'){
 const e=target(id),r=request(id),t=state.times.find((x:any)=>x.id===id);
 if(action==='folder')return linkFolder(id);
 if(action==='open-folder'){await api('open-folder',{id});return;}
 if(action==='detail')return showDetail(id);
 if(action==='edit')return editEntity(e);
 if(action==='component'){if(e.parentId)throw Error('Aprire lo stampo principale per aggiungere un componente.');return editEntity({},id);}
 if(action==='request')return editRequest({},id);
 if(action==='time')return editTime({},id);
 if(action==='construction')return construction(e);
 if(action==='history'){const result=await api('history',{id});$('historyBody').innerHTML=result.items.map((row:any)=>`<article class="history-entry"><h3>${esc(row.actor)} · ${esc(new Date(row.at).toLocaleString('it-IT',{timeZone:'Europe/Rome'}))}</h3><p>${esc(eventLabel(row.action))}</p>${historyValues(row.after)}</article>`).join('')||'<p>Nessuna registrazione.</p>';$('historyDialog').showModal();return;}
 if(kind==='request'&&!r)throw Error('Richiesta non trovata.');
 if(['edit-request','work-time','solicit','close-work','cancel-work'].includes(action)&&!active(r))throw Error('La richiesta è già conclusa o annullata.');
 if(action==='edit-request')return editRequest(r);
 if(action==='reopen-work')return form('Riapri intervento · '+label(target(r.entityId)),'<p>Le ore precedenti rimangono conservate. La lavorazione tornerà aperta e le analisi si aggiorneranno con i dati correnti.</p>',async()=>{await api('request-reopen',{item:r});});
 if(action==='work-time')return editTime({},r.entityId,r.id);
 if(action==='close-work'||action==='cancel-work')return closeWork(r,action==='close-work'?'closed':'cancelled');
 if(action==='solicit')return form('Sollecita · '+label(target(r.entityId)),field('note','Nota del sollecito','','textarea'),async values=>{await api('solicit',{item:{id:r.id,note:values.note}});solicitCounts.set(r.id,(solicitCounts.get(r.id)||0)+1);});
 if(action==='edit-time')return editTime(t);
 if(action==='void-time')return form('Annulla registrazione ore','<p>La registrazione resta conservata nello storico ed è esclusa dai totali correnti.</p>',async()=>{await api('time-void',{item:t});});
}
function eventLabel(action:string){return ({entity_create:'Creazione scheda',entity_edit:'Modifica scheda',entity_archive:'Archiviazione',entity_restore:'Ripristino',request_create:'Segnalazione lavorazione',request_edit:'Modifica segnalazione',request_solicit:'Sollecito',request_close:'Intervento concluso',request_cancel:'Richiesta annullata',time_create:'Registrazione ore',time_edit:'Correzione ore',time_void:'Annullamento ore',intervention_updates:'Aggiornamento scheda a seguito dell’intervento',request_reopen:'Richiesta riaperta',import_reconcile:'Associazione intervento storico',construction_close:'Costruzione conclusa',construction_reopen:'Costruzione riaperta',construction_date:'Correzione data conclusione costruzione',import:'Scheda iniziale'})[action]||action;}
function historyValues(after:any){if(!after)return '';const values=[['Codice',after.code],['Ore',after.hours],['Fase',moldPhases.find(([key])=>key===after.phase)?.[1]],['Stato',after.status?statusLabel(after.status):''],['Note',after.note||after.notes||after.closeNotes],...moldFields.map(([key,title])=>[title,after.data?.[key]])];return '<div class="mold-details">'+values.filter(([,v])=>v!==undefined&&v!=='').map(([k,v])=>`<div><strong>${esc(k)}</strong>${esc(v)}</div>`).join('')+'</div>';}
function showDetail(id:string){const changing=detailId!==id;detailId=id;renderDetail();if(changing)$('detailBody').scrollTop=0;if(!$('detailDialog').open)$('detailDialog').showModal();}
function renderDetail(){withMoldViewContinuity(renderDetailContent);}
function renderDetailContent(){const e=target(detailId);if(!e)return;const totals=state.totals[e.id]||{byType:{},lifetime:0},children=sortByCriteria<any>(state.entities.filter((x:any)=>x.parentId===e.id),sorts.detailComponents,(item,key)=>key==='code'?item.code:key==='type'?item.data.componentType:key==='state'?item.data.state:state.totals[item.id]?.lifetime),ids=[e.id,...children.map((x:any)=>x.id)],works=sortByCriteria<any>(state.requests.filter((r:any)=>ids.includes(r.entityId)),sorts.detailRequests,(item,key)=>key==='code'?label(target(item.entityId)):key==='type'?typeLabel(item.type):key==='priority'?(moldPriorities.indexOf(item.priority)<0?3:moldPriorities.indexOf(item.priority)):item[key]);
 const content=document.createElement('div');
 $('detailTitle').textContent=label(e)+(e.data.title?' · '+e.data.title:'');updateMoldMarkup($('detailActions'),[['edit','Modifica scheda'],...(!e.parentId?[['component','+ Componente']]:[]),['request','Segnala lavorazione'],['time','Registra ore costruzione'],['construction',e.constructionStatus==='closed'?'Riapri costruzione':'Concludi costruzione'],['history','Storico']].map(([action,title])=>`<button data-command="${action}" data-id="${esc(e.id)}">${title}</button>`).join(''));
 content.innerHTML=renderMoldSheet({item:e,entries:state.times,parentCode:target(e.parentId)?.code,components:`<section class="mold-sheet-group" data-sheet-group="components"><h3>4 \u00b7 Componenti e attrezzature</h3><h3 class="mold-section-title">Componenti (${children.length})</h3>${children.length?'<div class="mold-detail-table"><table id="detailComponents"><thead><tr><th>Codice</th><th>Tipo</th><th>Stato</th><th>Vita · h</th></tr></thead><tbody>'+children.map((c:any)=>`<tr data-kind="entity" data-id="${esc(c.id)}" tabindex="0"><td><button data-detail="${esc(c.id)}">${esc(c.code)}</button></td><td>${esc(c.data.componentType)}</td><td>${esc(c.data.state)}</td><td>${number(state.totals[c.id]?.lifetime)}</td></tr>`).join('')+'</tbody></table></div>':'<p class="mold-note">Nessun componente registrato singolarmente.</p>'}</section>`,summary:`<div class="mold-lifetime">${[...moldWorkTypes.map(([key,title])=>[title,number(totals.byType[key])+' h']),['Vita complessiva',number(totals.lifetime)+' h']].map(([title,value])=>`<div><strong>${title}</strong><span>${value}</span></div>`).join('')}</div>`});
 const interventions=document.createElement('section');interventions.id='detailInterventions';interventions.dataset.viewAnchor='interventions';interventions.innerHTML=`<h3 class="mold-section-title">Richieste e interventi</h3><div class="mold-detail-table"><table id="detailRequests"><thead><tr><th>Elemento</th><th>Lavorazione</th><th>Stato</th><th>Priorità</th><th>Note</th><th>Conclusione</th></tr></thead><tbody>${works.map((r:any)=>`<tr data-kind="request" data-id="${esc(r.id)}" tabindex="0"><td>${esc(label(target(r.entityId)))}</td><td>${typeLabel(r.type)}</td><td>${statusLabel(r.status)}</td><td>${esc(r.priority)}</td><td>${esc(r.notes)}</td><td>${date(moldConclusionDate(r.closedDate||'',r.closedAt))}</td></tr>`).join('')||'<tr><td colspan="6">Nessun intervento.</td></tr>'}</tbody></table></div>`;content.append(interventions);
 const times=sortByCriteria<any>(state.times.filter((t:any)=>!t.voided&&ids.includes(t.entityId)),sorts.detailTimes,(item,key)=>key==='code'?label(target(item.entityId)):key==='work'?typeLabel(item.requestId?request(item.requestId)?.type||'':'construction'):item[key]),initial=retainedRows(times,$('detailTimes'));
 const timeRow=(t:any)=>`<tr data-kind="time" data-id="${esc(t.id)}" tabindex="0"><td>${esc(label(target(t.entityId)))}</td><td>${typeLabel(t.requestId?request(t.requestId)?.type||'':'construction')}${t.scope==='equipment'?' · attrezzature':''}</td><td>${esc(moldPhases.find(([key])=>key===t.phase)?.[1])||'—'}</td><td>${t.clock==='operator'?'Operatore':t.clock==='machine'?'Macchina':'—'}</td><td>${number(t.hours)}</td><td>${esc(t.operator)}</td><td>${date(t.date)}</td></tr>`;
 const ledger=document.createElement('section');ledger.id='detailLedger';ledger.dataset.viewAnchor='ledger';ledger.innerHTML='<h3 class="mold-section-title">Registrazioni ore \u00b7 stampo e componenti</h3><div class="mold-detail-table table-scroll"><table id="detailTimes"><thead><tr><th>Elemento</th><th>Lavorazione</th><th>Fase</th><th>Tipo ore</th><th>Ore</th><th>Operatore</th><th>Data lavoro</th></tr></thead><tbody>'+ (times.length?times.slice(0,initial).map(timeRow).join(''):'<tr><td colspan="7">Nessuna registrazione ore.</td></tr>')+'</tbody></table></div>';
 content.append(ledger);updateMoldMarkup($('detailBody'),content.innerHTML);mountMoldNavigation($('detailBody'),$('detailNavigation'));
 const table=$('detailTimes') as HTMLTableElement,append=(a:number,b:number)=>appendTableHtml(table,'<tbody>'+times.slice(a,b).map(timeRow).join('')+'</tbody>');
 continueTableOnScroll({table,total:times.length,initial,batch:100,append});
 const bindDetail=(id:string,fields:string[][])=>{const table=$(id);if(!table)return;const columns=fields.map(([key,label])=>({key,label})),change=(next:SortCriterion[])=>{const top=$('detailBody').scrollTop;sorts[id]=next;renderDetail();$('detailBody').scrollTop=top;};bindStableSorting(table,columns,sorts[id],change);};
 bindDetail('detailTimes',[['code','Elemento'],['work','Lavorazione'],['phase','Fase'],['clock','Tipo ore'],['hours','Ore'],['operator','Operatore'],['date','Data lavoro']]);
 bindDetail('detailComponents',[['code','Codice'],['type','Tipo'],['state','Stato'],['lifetime','Vita · h']]);bindDetail('detailRequests',[['code','Elemento'],['type','Lavorazione'],['status','Stato'],['priority','Priorità'],['notes','Note'],['closedDate','Conclusione']]);
}
async function loadAnnual(){annual=await api('annual-get',{year:$('annualYear').value});renderAnnual();}
function renderAnnual(){withMoldViewContinuity(renderAnnualContent);}
function renderAnnualContent(){
 if(!annual)return;
 $('annualYearLabel').textContent=$('annualScope').value==='in-progress'?'Anno di avvio':'Anno di conclusione';
 $('annualStatus').textContent=annual.mode==='live'?'Aggiornamento automatico \u00b7 '+new Date(annual.report.computedAt).toLocaleTimeString('it-IT',{timeZone:'Europe/Rome'}):'Aggiornare il backend AyPi';
 updateMoldMarkup($('annualBody'),renderMoldAnnualView(annual,$('annualKind').value,$('annualScope').value));
}
function annualForm(){if(!annual)throw Error('Caricare prima l\u2019anno.');form('Soglie annuali '+annual.year,field('designThreshold','Soglia annuale progettazione, simulazione e CAM \u00b7 h',annual.designThreshold??'','number')+field('mechanicalThreshold','Soglia annuale lavorazione meccanica \u00b7 h',annual.mechanicalThreshold??'','number'),async values=>{await api('annual',{item:{...values,year:annual.year,revision:annual.revision,operation:'save'}});},'Le soglie valgono soltanto per l\u2019anno selezionato. I risultati si aggiornano sempre con i dati delle schede.');}
function notificationSettings(){const settings=state.notificationSettings;form('Notifiche alle postazioni',state.profiles.map((profile:any)=>`<label class="mold-check"><input type="checkbox" name="profile:${esc(profile.id)}" ${settings.recipients.includes(profile.id)?'checked':''}>${esc(profile.name)}</label>`).join(''),async values=>{await api('notification-settings',{item:{revision:settings.revision,recipients:Object.entries(values).filter(([,v])=>v).map(([key])=>key.slice(8))}});},'Scegli i profili di postazione configurati nella home. Le richieste restano disponibili e si aggiornano anche mentre AyPi è aperto.');}
function issueForm(id:string){const issue=state.importIssues.find((i:any)=>i.id===id);if(!issue)return;
 const flags=issue.type==='flags',keep=issue.type==='existing';
 form(keep?'Confronto dati · '+issue.code:flags?'Associa segnalazioni · '+issue.code:'Associa intervento storico · '+issue.code,
  keep?'<p>Conserva i dati attualmente presenti in AyPi. La verifica resta conservata nello storico.</p>':(flags?field('flagIndex','Segnalazione','0','select',issue.raw.map((r:any,i:number)=>[String(i),typeLabel(r.type)+' · '+(r.notes||'')])):'')+field('entityId','Codice stampo / componente','','select',flags?entityOptions().filter(([key])=>!key||key===issue.entityId||target(key)?.parentId===issue.entityId):entityOptions(),true),
  async values=>{await api('resolve-import',{item:{id:issue.id,entityId:values.entityId,flagIndex:values.flagIndex,keepCurrent:keep}});},'Seleziona l’elemento a cui appartiene la registrazione.');
}
function loginEmployees(){$('loginEmployee').innerHTML='<option value="">Seleziona dipendente</option>'+(groups[$('loginDepartment').value]||[]).map(name=>`<option>${esc(name)}</option>`).join('');}
async function employees(){const result=await api('employees');groups=result.groups;$('loginDepartment').innerHTML=Object.keys(groups).sort().map(name=>`<option>${esc(name)}</option>`).join('');loginEmployees();}
$('loginDepartment').onchange=loginEmployees;$('loginRetry').onclick=()=>void work(employees,'loginError');$('loginClose').onclick=$('close').onclick=()=>ipc.send('mold-close');$('loginDialog').addEventListener('cancel',(e:Event)=>{e.preventDefault();ipc.send('mold-close');});
$('loginForm').onsubmit=(e:Event)=>{e.preventDefault();void work(async()=>{const result=await api('login',{name:$('loginEmployee').value});actor=result.actor;state=result;void rememberSuccessfulLogin(actor,$('loginDepartment').value);$('actor').textContent=actor;$('loginDialog').close();$('workspace').hidden=false;for(const id of ['new','notifications','export','refresh'])$(id).disabled=false;render();},'loginError');};
$('editForm').onsubmit=(e:Event)=>{e.preventDefault();void work(async()=>{if(!submit)return;await submit(collect());$('editDialog').close();await refresh();$('status').textContent='Salvato.';},'editError');};$('cancelEdit').onclick=()=>void closeEdit();$('editDialog').addEventListener('cancel',(e:Event)=>{e.preventDefault();void closeEdit();});window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue=false;}});
for(const button of document.querySelectorAll<HTMLElement>('[data-close]'))button.onclick=()=>$(button.dataset.close!).close();$('detailDialog').addEventListener('close',()=>detailId='');
for(const button of document.querySelectorAll<HTMLElement>('[data-tab]'))button.onclick=()=>showTab(button.dataset.tab!);
for(const id of ['search','entityKind','onlyPending','requestState','requestSearch','timeSearch'])$(id).addEventListener(id.toLowerCase().includes('search')?'input':'change',render);
document.addEventListener('click',event=>{const element=event.target as HTMLElement,step=element.closest<HTMLElement>('[data-sheet-step]');if(step){const dock=step.closest<HTMLElement>('[data-sheet-navigation]'),scroll:HTMLElement=dock?$(dock.dataset.sheetNavigation!):step.closest('.mold-sheet')!.parentElement!,section=scroll.querySelector<HTMLElement>('[data-sheet-group='+step.dataset.sheetStep+']');if(section)scroll.scrollTo({top:scroll.scrollTop+section.getBoundingClientRect().top-scroll.getBoundingClientRect().top-6});return;}const browse=element.closest('[data-folder-browse]'),folder=element.closest<HTMLElement>('[data-folder-open]'),link=element.closest<HTMLElement>('[data-folder-link]');if(browse){void work(async()=>{const input=$('fields').querySelector('[name="data:folderPath"]');const selected=await api('choose-folder',{path:input.value});if(!selected.canceled)input.value=selected.path;},'editError');return;}if(folder){void work(async()=>{await api('open-folder',{id:folder.dataset.folderOpen});});return;}if(link){void work(()=>linkFolder(link.dataset.folderLink!));return;}const detail=element.closest<HTMLElement>('[data-detail]'),cmd=element.closest<HTMLElement>('[data-command]'),issue=element.closest<HTMLElement>('[data-issue]');if(detail)showDetail(detail.dataset.detail!);else if(cmd)void work(()=>command(cmd.dataset.command!,cmd.dataset.id!));else if(issue)issueForm(issue.dataset.issue!);});
document.addEventListener('contextmenu',event=>{const row=(event.target as Element).closest<HTMLElement>('[data-kind][data-id]');if(!row)return;event.preventDefault();void work(async()=>{await api('context',{kind:row.dataset.kind,id:row.dataset.id});});});
document.addEventListener('keydown',event=>{const row=(event.target as Element).closest<HTMLElement>('[data-kind][data-id]');if(row&&(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))){event.preventDefault();row.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));}if(row&&event.key==='Enter'&&row.dataset.kind==='entity'&&!(event.target as Element).closest('button,a,input,select,textarea'))showDetail(row.dataset.id!);});
ipc.on('mold-command',(_event:any,p:any)=>void work(()=>command(p.action,p.id,p.kind)));
ipc.on('mold-notifications',(_event:any,p:any)=>{let changed=false;for(const r of p.items||[]){const count=r.solicits?.length||0;if(solicitCounts.get(r.id)!==count){solicitCounts.set(r.id,count);changed=true;}}if(actor&&changed)render();});
$('new').onclick=()=>editEntity();$('newRequest').onclick=()=>editRequest();$('newTime').onclick=()=>editTime();$('notifications').onclick=notificationSettings;$('refresh').onclick=()=>void work(refresh);$('info').onclick=()=>$('infoDialog').showModal();
$('annualYear').onchange=()=>void work(loadAnnual);$('annualLoad').onclick=()=>void work(loadAnnual);$('annualKind').onchange=$('annualScope').onchange=renderAnnual;$('annualSettings').onclick=()=>void work(async()=>{if(!annual||annual.year!==Number($('annualYear').value))await loadAnnual();annualForm();});$('annualExport').onclick=()=>void work(async()=>{await api('export',{year:$('annualYear').value});});
$('export').onclick=()=>void work(async()=>{await api('export',{rows:sortByCriteria(registryRows,sorts.entities,(item,key)=>item[key]).map(e=>({Codice:label(e),Denominazione:e.name,Cliente:e.customer,Materiale:e.material,Stato:e.state,'Ore costruzione':e.construction,'Ore interventi':e.intervention,'Ore vita':e.lifetime,'Cartella documenti':e.folderPath}))});});
void work(async()=>{$('loginDialog').showModal();await employees();},'loginError');
const refreshTimer=setInterval(()=>void backgroundRefresh(),15000);window.addEventListener('unload',()=>clearInterval(refreshTimer));
