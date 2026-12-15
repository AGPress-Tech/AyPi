import Chart from "chart.js/auto";
import type { Project } from "../../../backend/src/modules/work-planner/model";
import { confirmDiscardChanges } from "../modules/confirm-discard";
import { analysisChartControls } from "../modules/analysis-chart-controls";
import { installAnalysisWorkspace } from "../modules/analysis-workspace";
import { analysisSelectionHighlight } from "../modules/analysis-selection-highlight";
import { bindSortingHeaders } from "../modules/table-sorting";
import { continueTableOnScroll } from "../modules/table-scroll-loader";
import { sortByCriteria, SortCriterion } from "../../main/modules/analysis-sorting";
const ipc = require("electron").ipcRenderer;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const statuses = ["Non Iniziato", "In Corso", "In Sospeso", "Completato"], priorities = ["ALTA", "MEDIA", "BASSA", "N.D."];
const today = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(new Date());
const number = (n: number) => new Intl.NumberFormat("it-IT",{maximumFractionDigits:3}).format(n);
const civil = (s: string) => s ? s.split("-").reverse().join("/") : "—";
const fields = ["title","subject","status","priority","description","nextStep","progress","createdDate","updatedDate","completedDate","dueDate"];
const labels: Record<string,string> = {title:"Titolo",subject:"Ambito",status:"Stato",priority:"Priorità",description:"Descrizione",nextStep:"Prossimo passo",progress:"Avanzamento %",createdDate:"Creazione",updatedDate:"Aggiornamento",completedDate:"Completamento",dueDate:"Scadenza"};
let projects: Project[] = [], imports: any[] = [], loaded=false, loading=false, saving=false, importing=false;
let selected: Project | null = null, dirty=false, operationId="", historyVersion=0, revision=0, view="board";
let preview: any = null, chartStatuses=new Set<string>(), chartSubjects=new Set<string>();
let sorting: SortCriterion[] = [{key:"priority",direction:"asc"},{key:"updatedDate",direction:"desc"}];
const charts = new Map<string,Chart>(), projectDialog=$<HTMLDialogElement>("projectDialog"), importDialog=$<HTMLDialogElement>("importDialog"), projectForm=$<HTMLFormElement>("projectForm");
const workspace = installAnalysisWorkspace({key:"work-planner",actions:$("chartActions"),container:()=>$("dashboard"),reset:resetCharts,sources:[{id:"statusChart",title:"Progetti per stato"},{id:"subjectChart",title:"Ambiti di lavoro"},{id:"monthChart",title:"Completamenti nel tempo"}],metrics:[{id:"count",title:"Numero progetti"}],revision:()=>[revision,[...chartStatuses],[...chartSubjects],manual().map(p=>p.id)],build:spec=>{
    const data=aggregation(spec.source,manual()); return config(spec.source,data.labels.slice(-spec.limit),data.counts.slice(-spec.limit),spec.kind);
},persistence:{load:()=>call("work-planner-preferences-load"),save:p=>call("work-planner-preferences-save",p)}});
Chart.register(analysisSelectionHighlight);
for(const id of ["statusChart","subjectChart","monthChart"]) document.querySelector(`[data-chart-controls=${id}]`)!.innerHTML=analysisChartControls(id,id==="statusChart"?"Progetti per stato":id==="subjectChart"?"Ambiti di lavoro":"Completamenti nel tempo");
function value(name:string) { return (projectForm.elements.namedItem(name) as HTMLInputElement).value; }
function message(text:string,error=false) { $("loadState").textContent=text; $("loadState").classList.toggle("planner-error",error); }
async function call(channel:string,payload?:any) { const result=await ipc.invoke(channel,payload); if(!result?.ok)throw Error(result?.error||"Operazione non riuscita."); return result; }
function manual() {
    const q=$<HTMLInputElement>("search").value.trim().toLocaleLowerCase("it");
    return projects.filter(p=>(!q||[p.title,p.subject,p.description,p.nextStep].some(s=>s.toLocaleLowerCase("it").includes(q)))&&(!$<HTMLSelectElement>("subject").value||p.subject===$<HTMLSelectElement>("subject").value)&&(!$<HTMLSelectElement>("priority").value||p.priority===$<HTMLSelectElement>("priority").value)&&(!$<HTMLSelectElement>("status").value||p.status===$<HTMLSelectElement>("status").value));
}
function selectedSample(rows=manual()) { return rows.filter(p=>(!chartStatuses.size||chartStatuses.has(p.status))&&(!chartSubjects.size||chartSubjects.has(p.subject||"Senza ambito"))); }
function ordered(rows:Project[]) { return sortByCriteria(rows,sorting,(p,key)=>key==="priority"?priorities.indexOf(p.priority):key==="progress"?p.progress:(p as any)[key]||null); }
function subjects() {
    const select=$<HTMLSelectElement>("subject"), previous=select.value;
    const names=[...new Set(projects.map(p=>p.subject).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"it"));
    select.innerHTML='<option value="">Tutti gli ambiti</option>'+names.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join("");
    // Keep an active filter even if its last project was renamed by another PC.
    if(previous&&!names.includes(previous))select.add(new Option(previous,previous));
    select.value=previous;$("subjects").innerHTML=names.map(s=>`<option value="${esc(s)}"></option>`).join("");
}
function renderBoard(rows:Project[]) {
    const scroll=[...$("board").querySelectorAll<HTMLElement>(".planner-cards")].map(e=>e.scrollTop);
    const focus=(document.activeElement as HTMLElement)?.dataset.project;
    $("board").innerHTML=statuses.map((status,i)=>{const group=ordered(rows.filter(p=>p.status===status));return `<article class="planner-column"><h2>${esc(status)}<span>${number(group.length)}</span></h2><div class="planner-cards" data-column="${i}">${group.length?group.map(p=>`<button class="planner-card" data-project="${p.id}"><span class="planner-meta"><span>${esc(p.subject||"Senza ambito")}</span><span class="planner-priority">${esc(p.priority)}</span></span><strong>${esc(p.title)}</strong>${p.nextStep||p.description?`<p>${esc((p.nextStep||p.description).slice(0,160))}${(p.nextStep||p.description).length>160?"…":""}</p>`:""}<small>${p.dueDate?"Scadenza "+civil(p.dueDate):"Aggiornato "+civil(p.updatedDate)}${p.progress!==null?" · "+number(p.progress)+"%":""}</small></button>`).join(""):'<p class="planner-empty">Nessun progetto</p>'}</div></article>`;}).join("");
    $("board").querySelectorAll<HTMLElement>(".planner-cards").forEach((e,i)=>e.scrollTop=scroll[i]||0);
    if(focus)$("board").querySelector<HTMLElement>(`[data-project="${focus}"]`)?.focus({preventScroll:true});
}
const columns=["title","subject","priority","status","progress","updatedDate","dueDate"].map(key=>({key,label:labels[key]}));
function renderList(rows:Project[]) {
    const table=$<HTMLTableElement>("projectsTable"), body=table.tBodies[0], parent=table.parentElement!, top=parent.scrollTop, left=parent.scrollLeft;
    const loadedCount=body.rows.length, sorted=ordered(rows);table.tHead!.rows[0].innerHTML=columns.map(()=>"<th></th>").join("");
    bindSortingHeaders(table,columns,sorting,next=>{sorting=next;renderAll();});
    body.innerHTML="";
    const append=(from:number,to:number)=>body.insertAdjacentHTML("beforeend",sorted.slice(from,to).map(p=>`<tr>${columns.map(c=>`<td>${c.key==="title"?`<button class="row-link" data-project="${p.id}">${esc(p.title)}</button>`:c.key.endsWith("Date")?civil((p as any)[c.key]):c.key==="progress"?(p.progress===null?"—":number(p.progress)+"%"):esc((p as any)[c.key])}</td>`).join("")}</tr>`).join(""));
    const initial=Math.min(sorted.length,Math.max(150,loadedCount));append(0,initial);continueTableOnScroll({table,total:sorted.length,initial,batch:150,append});parent.scrollTop=top;parent.scrollLeft=left;
}
function aggregation(id:string,rows:Project[]) {
    const key=(p:Project)=>id==="statusChart"?p.status:id==="subjectChart"?p.subject||"Senza ambito":p.status==="Completato"&&p.completedDate?p.completedDate.slice(0,7):"";
    let labels=id==="statusChart"?statuses:[...new Set(rows.map(key).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"it"));
    if(id==="monthChart"&&labels.length){
        const first=labels[0].split("-").map(Number),last=labels[labels.length-1].split("-").map(Number),from=first[0]*12+first[1]-1,to=last[0]*12+last[1]-1;
        labels=Array.from({length:to-from+1},(_,i)=>`${Math.floor((from+i)/12)}-${String((from+i)%12+1).padStart(2,"0")}`);
    }
    return {labels,counts:labels.map(s=>rows.filter(p=>key(p)===s).length)};
}
function toggle(set:Set<string>,key:string,multiple:boolean) { const exists=set.has(key);if(!multiple)set.clear();if(!exists)set.add(key);else set.delete(key); }
function config(id:string,labels:string[],counts:number[],kind:any="bar"):any {
    const active=chartStatuses.size||chartSubjects.size, subset=aggregation(id,selectedSample()), selected=labels.map(s=>subset.counts[subset.labels.indexOf(s)]||0);
    const color=getComputedStyle(document.body).getPropertyValue("--ops-accent").trim(),horizontal=id==="subjectChart"&&kind==="bar";
    const datasets:any[]=[{label:active?"Totale":"Progetti",data:counts,backgroundColor:active?"#d7e7ef":color,borderColor:active&&kind==="line"?"#b1c6d1":color,highlightValues:active?selected:undefined,highlightColor:color,highlightColors:labels.map(()=>color)}];
    if(active&&kind==="line")datasets.push({label:"Selezione",data:selected,borderColor:color,backgroundColor:color});
    return {type:kind,data:{labels,datasets},options:{responsive:true,maintainAspectRatio:false,animation:false,indexAxis:horizontal?"y":"x",plugins:{legend:{display:!!active&&kind==="line",position:"bottom"},tooltip:{callbacks:{label:(ctx:any)=>ctx.dataset.label+": "+number(Number(ctx.raw))+(active&&kind!=="line"?" · selezionati "+number(selected[ctx.dataIndex]):"")}}},...(kind==="doughnut"?{}:{scales:{x:{beginAtZero:horizontal,ticks:horizontal?{precision:0}:{maxRotation:60}},y:{beginAtZero:!horizontal,ticks:horizontal?{autoSkip:false,font:{size:10}}:{precision:0}}}}),onClick:(event:any,elements:any[])=>{const key=labels[elements[0]?.index];if(!key||id==="monthChart")return;toggle(id==="statusChart"?chartStatuses:chartSubjects,key,!!(event.native?.ctrlKey||event.native?.metaKey));renderAll();}}};
}
function renderDashboard() {
    if($("dashboard").hidden)return;
    const base=manual(),rows=selectedSample(base),done=rows.filter(p=>p.status==="Completato").length;
    $("kpis").innerHTML=[["Progetti selezionati",rows.length],["In corso",rows.filter(p=>p.status==="In Corso").length],["Completati",done],["Oltre scadenza",rows.filter(p=>p.status!=="Completato"&&p.dueDate&&p.dueDate<today()).length]].map(([label,n])=>`<article><span>${label}</span><strong>${number(Number(n))}</strong></article>`).join("");
    $("chartSelection").textContent=chartStatuses.size||chartSubjects.size?"Selezione: "+[...chartStatuses,...chartSubjects].join(", "):"Seleziona uno stato o un ambito nei grafici";
    for(const id of ["statusChart","subjectChart","monthChart"]) {
        const data=aggregation(id,base), kind=id==="monthChart"?"line":"bar", existing=charts.get(id), next=config(id,data.labels,data.counts,kind);
        if(id==="subjectChart")$(id).parentElement!.style.minHeight=Math.max(240,data.labels.length*20)+"px";
        if(existing){existing.data=next.data;existing.options=next.options;existing.update("none");}else charts.set(id,new Chart($<HTMLCanvasElement>(id),next));
    }
    workspace.sync();
}
function renderInfo() {
    const missing=projects.filter(p=>p.status==="Completato"&&!p.completedDate).length;
    $("sourceInfo").innerHTML=`<h3>Origine dei dati</h3>${imports.length?imports.map(i=>`<p>${esc(i.source)} · foglio ${esc(i.sheet)}<br>${number(i.count)} progetti importati il ${esc(new Date(i.importedAt).toLocaleString("it-IT",{timeZone:"Europe/Rome"}))}. Il file originale non viene modificato.</p>`).join(""):'<p>Nessun file importato.</p>'}<p>${number(missing)} progetti completati senza data: esclusi dal grafico mensile, presenti nei conteggi per stato. I vecchi aggiornamenti non presenti nell'Excel non possono essere ricostruiti; lo storico dettagliato parte dall'importazione.</p>`;
}
function renderAll() {const rows=selectedSample();$("resultCount").textContent=number(rows.length)+" / "+number(projects.length)+" progetti";renderBoard(rows);renderList(rows);renderDashboard();renderInfo();}
function resetCharts() {chartStatuses.clear();chartSubjects.clear();renderAll();}
async function load() {
    if(loading)return;loading=true;$<HTMLButtonElement>("refresh").disabled=true;message("Caricamento dei progetti…");
    try {const result=await call("work-planner-load");projects=result.projects;imports=result.imports;loaded=true;revision++;subjects();renderAll();message(result.syncWarning||(projects.length?"":"L'archivio è vuoto. Importa il tuo programma Excel oppure crea il primo progetto."));return true;}
    catch(e){message((loaded?"Aggiornamento non riuscito: i dati mostrati restano quelli dell'ultima lettura. ":"")+(e as Error).message,true);return false;}
    finally{loading=false;$<HTMLButtonElement>("refresh").disabled=false;$<HTMLButtonElement>("newProject").disabled=!loaded;$<HTMLButtonElement>("importExcel").disabled=!loaded||projects.some(p=>p.id!=="aypi-git");}
}
function populate(entity:Project|null) {
    selected=entity;const initial=entity||{status:"Non Iniziato",priority:"MEDIA",createdDate:today(),updatedDate:today()};
    for(const key of fields)(projectForm.elements.namedItem(key) as HTMLInputElement).value=String((initial as any)[key]??"");
    $("projectTitle").textContent=entity?"Scheda progetto":"Nuovo progetto";$<HTMLTextAreaElement>("updateNote").value="";
    $("updateForm").hidden=!entity;$("projectError").textContent="";$("history").innerHTML="";$("projectOrigin").textContent=entity?.origin?`Origine: ${entity.origin.sheet}, riga ${entity.origin.row}. Versione corrente: ${entity.revision}.`:entity?`Versione corrente: ${entity.revision}.`:"Lo storico inizierà al primo salvataggio.";
    $("reloadProject").hidden=!entity;
    for(const key of ["title","subject","priority"]){const field=projectForm.elements.namedItem(key) as HTMLInputElement;if(field.tagName==="SELECT")field.disabled=entity?.managed==="aypi-git";else field.readOnly=entity?.managed==="aypi-git";}
    dirty=false;operationId="";
}
async function openProject(id?:string) {
    if(saving||!(await allowDiscard()))return;
    populate(id?projects.find(p=>p.id===id)||null:null);if(!projectDialog.open)projectDialog.showModal();
    if(selected)void loadHistory(selected.id);else (projectForm.elements.namedItem("title") as HTMLInputElement).focus();
}
async function loadHistory(id:string) {
    const token=++historyVersion;$("history").textContent="Caricamento storico…";
    try {const result=await call("work-planner-history",id);if(token!==historyVersion||selected?.id!==id)return;$("history").innerHTML=result.events.map((e:any)=>{
        const changes=e.previous?fields.filter(k=>e.snapshot[k]!==e.previous[k]).map(k=>`<li>${esc(labels[k])}: ${esc(e.previous[k]??"—")} → ${esc(e.snapshot[k]??"—")}</li>`).join(""):"";
        return `<article><h4>${esc(({import:"Importazione Excel",create:"Progetto creato",edit:"Dati modificati",update:"Aggiornamento",git:"Commit Git"} as any)[e.kind]||e.kind)} · ${esc(e.actor)}${e.commit?" · "+esc(e.commit.hash.slice(0,12)):""}</h4><time>${esc(new Date(e.recordedAt).toLocaleString("it-IT",{timeZone:"Europe/Rome"}))} · versione ${e.revision}</time>${e.note?`<p>${esc(e.note)}</p>`:""}${changes?`<details><summary>Dati modificati</summary><ul>${changes}</ul></details>`:""}${e.kind==="import"?'<p class="muted">Fotografia del file originale; le date del progetto restano quelle dell’Excel.</p>':""}</article>`;
    }).join("");}catch(e){if(token===historyVersion)$("history").textContent=(e as Error).message;}
}
async function allowDiscard() {return !dirty||await confirmDiscardChanges();}
async function closeProject() {if(saving||!(await allowDiscard()))return;dirty=false;historyVersion++;projectDialog.close();}
function collect() {const data:any={};for(const key of fields)data[key]=value(key);data.progress=data.progress===""?null:Number(data.progress);return data;}
async function save(kind:"edit"|"update") {
    if(saving||!projectForm.reportValidity())return;
    const note=$<HTMLTextAreaElement>("updateNote").value.trim();
    if(kind==="update"&&!note){$<HTMLTextAreaElement>("updateNote").reportValidity();return;}
    const entity=collect();if(kind==="update"&&selected&&entity.updatedDate===selected.updatedDate)entity.updatedDate=today();
    if(!operationId)operationId=crypto.randomUUID();saving=true;$("projectError").textContent="";
    const controls=[...projectDialog.querySelectorAll<HTMLInputElement|HTMLButtonElement>("input,select,textarea,button")], states=controls.map(e=>e.disabled);controls.forEach(e=>e.disabled=true);
    try{const result=await call("work-planner-save",{id:selected?.id,revision:selected?.revision,project:entity,note,kind,requestId:operationId});
        const at=projects.findIndex(p=>p.id===result.project.id);if(at<0)projects.push(result.project);else projects[at]=result.project;
        revision++;populate(result.project);subjects();renderAll();void loadHistory(result.project.id);$<HTMLButtonElement>("importExcel").disabled=projects.some(p=>p.id!=="aypi-git");
    }catch(e){$("projectError").textContent=(e as Error).message;}
    finally{saving=false;controls.forEach((e,i)=>e.disabled=states[i]);}
}
async function importPreview(choose=false) {
    if(importing||!loaded)return;
    $<HTMLButtonElement>("importExcel").disabled=true;
    try{const result=await call("work-planner-import-preview",{choose});if(result.canceled)return;preview=result.preview;$("importError").textContent="";$("importSummary").textContent=`${preview.projects.length} progetti · ${preview.sheet} · ${preview.source}`;
        $("importWarnings").innerHTML=preview.warnings.length?`<details><summary>${preview.warnings.length} segnalazioni conservate senza inventare date</summary><ul>${preview.warnings.map((w:string)=>`<li>${esc(w)}</li>`).join("")}</ul></details>`:"Nessuna anomalia rilevata.";
        $("importRows").innerHTML=preview.projects.map((p:any)=>`<tr><td>${p.row}</td><td>${esc(p.title)}</td><td>${esc(p.status)}</td><td>${esc(p.subject)}</td></tr>`).join("");if(!importDialog.open)importDialog.showModal();
    }catch(e){if(importDialog.open)$("importError").textContent=(e as Error).message;else message((e as Error).message,true);}finally{$<HTMLButtonElement>("importExcel").disabled=!loaded||projects.some(p=>p.id!=="aypi-git");}
}
$("confirmImport").onclick=async()=>{
    if(importing||!preview)return;importing=true;$("importError").textContent="";const controls=[...importDialog.querySelectorAll<HTMLButtonElement>("button")];controls.forEach(e=>e.disabled=true);
    try{await call("work-planner-import-commit",{token:preview.token});preview=null;importDialog.close();await load();}
    catch(e){$("importError").textContent=(e as Error).message;}finally{importing=false;controls.forEach(e=>e.disabled=false);}
};
$("chooseExcel").onclick=()=>void importPreview(true);$("cancelImport").onclick=()=>{if(!importing)importDialog.close();};importDialog.addEventListener("cancel",e=>{if(importing)e.preventDefault();});
$("newProject").onclick=()=>void openProject();$("closeProject").onclick=()=>void closeProject();projectDialog.addEventListener("cancel",e=>{e.preventDefault();void closeProject();});
$("reloadProject").onclick=async()=>{if(saving||!selected||!(await allowDiscard()))return;const id=selected.id;if(await load()){populate(projects.find(p=>p.id===id)||null);void loadHistory(id);}};
projectForm.onsubmit=e=>{e.preventDefault();void save("edit");};$<HTMLFormElement>("updateForm").onsubmit=e=>{e.preventDefault();void save("update");};
projectDialog.addEventListener("input",()=>{dirty=true;operationId="";});projectDialog.addEventListener("change",()=>{dirty=true;operationId="";});
$("refresh").onclick=()=>void load();$("close").onclick=()=>window.close();$("importExcel").onclick=()=>void importPreview();
for(const id of ["search","subject","priority","status"])$(id).addEventListener(id==="search"?"input":"change",()=>{revision++;renderAll();});
$("resetFilters").onclick=()=>{for(const id of ["search","subject","priority","status"])($<HTMLInputElement>(id)).value="";resetCharts();};
document.addEventListener("click",e=>{const target=(e.target as HTMLElement).closest<HTMLElement>("[data-project]");if(target)void openProject(target.dataset.project);});
document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach(b=>b.onclick=()=>{view=b.dataset.view!;for(const id of ["board","dashboard","list","info"])$(id).hidden=id!==view;document.querySelectorAll("[data-view]").forEach(e=>e.classList.toggle("active",(e as HTMLElement).dataset.view===view));if(view==="dashboard")renderDashboard();});
window.addEventListener("beforeunload",e=>{if(dirty||saving||importing){e.preventDefault();e.returnValue="";}});
void load();
