import Chart from "chart.js/auto";
import type { Project } from "../../../backend/src/modules/work-planner/model";
import { confirmDiscardChanges } from "../modules/confirm-discard";
import { analysisChartControls } from "../modules/analysis-chart-controls";
import { installAnalysisWorkspace } from "../modules/analysis-workspace";
import { analysisSelectionHighlight } from "../modules/analysis-selection-highlight";
import { bindSortingHeaders } from "../modules/table-sorting";
import { continueTableOnScroll } from "../modules/table-scroll-loader";
import { sortByCriteria, SortCriterion } from "../../main/modules/analysis-sorting";
import { Activity, isUpdate, projectUpdateCounts, monthlyUpdates } from "../../main/modules/work-planner/activity";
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
let activity:Activity[]=[], updateCounts=new Map<string,number>();
let selected: Project | null = null, dirty=false, operationId="", historyVersion=0, revision=0, view="board";
let preview: any = null, chartStatuses=new Set<string>(), chartSubjects=new Set<string>();
let sorting: SortCriterion[] = [{key:"priority",direction:"asc"},{key:"title",direction:"asc"}];
type ChoiceFilters = {priority:Set<string>;status:Set<string>};
const defaultChoices=(list:boolean):ChoiceFilters=>({priority:new Set(priorities),status:new Set(statuses.filter(s=>!list||s!=="Completato"))});
const choices={common:defaultChoices(false),list:defaultChoices(true)};
let filterScope:"common"|"list"="common";
const charts = new Map<string,Chart>(), projectDialog=$<HTMLDialogElement>("projectDialog"), importDialog=$<HTMLDialogElement>("importDialog"), projectForm=$<HTMLFormElement>("projectForm");
const workspace = installAnalysisWorkspace({key:"work-planner",actions:$("chartActions"),container:()=>$("dashboard"),reset:resetCharts,sources:[{id:"statusChart",title:"Progetti per stato"},{id:"subjectChart",title:"Aggiornamenti per ambito"},{id:"monthChart",title:"Aggiornamenti mensili"},{id:"aypiChart",title:"Attività AyPi"}],metrics:[{id:"count",title:"Conteggio della vista"}],revision:()=>[revision,[...chartStatuses],[...chartSubjects],manual().map(p=>p.id)],build:spec=>{
    const data=aggregation(spec.source,manual()); return config(spec.source,data.labels.slice(-spec.limit),data.counts.slice(-spec.limit),spec.kind);
},persistence:{load:()=>call("work-planner-preferences-load"),save:p=>call("work-planner-preferences-save",p)}});
Chart.register(analysisSelectionHighlight);
for(const id of ["statusChart","subjectChart","monthChart","aypiChart"]) document.querySelector(`[data-chart-controls=${id}]`)!.innerHTML=analysisChartControls(id,id==="statusChart"?"Progetti per stato":id==="subjectChart"?"Aggiornamenti per ambito":id==="monthChart"?"Aggiornamenti mensili":"Attività AyPi");
function value(name:string) { return (projectForm.elements.namedItem(name) as HTMLInputElement).value; }
function message(text:string,error=false) { $("loadState").textContent=text; $("loadState").classList.toggle("planner-error",error); }
async function call(channel:string,payload?:any) { const result=await ipc.invoke(channel,payload); if(!result?.ok)throw Error(result?.error||"Operazione non riuscita."); return result; }
function manual() {
    const q=$<HTMLInputElement>("search").value.trim().toLocaleLowerCase("it");
    return projects.filter(p=>(!q||[p.title,p.subject,p.description,p.nextStep].some(s=>s.toLocaleLowerCase("it").includes(q)))&&(!$<HTMLSelectElement>("subject").value||p.subject===$<HTMLSelectElement>("subject").value)&&choices[filterScope].priority.has(p.priority)&&choices[filterScope].status.has(p.status));
}
function renderChoices() {
    for(const id of ["priority","status"] as const){
        const values=choices[filterScope][id],all=id==="priority"?priorities:statuses;
        $(id).querySelectorAll<HTMLInputElement>("input[type=checkbox]").forEach(e=>e.checked=values.has(e.value));
        $(id).querySelector("summary")!.textContent=values.size===all.length?(id==="priority"?"Tutte":"Tutti"):values.size===0?"Nessuno":values.size===1?[...values][0]:`${values.size} ${id==="priority"?"priorità":"stati"}`;
    }
}
function bindChoices() {
    for(const id of ["priority","status"] as const){
        $(id).addEventListener("change",()=>{
            choices[filterScope][id]=new Set([...$(id).querySelectorAll<HTMLInputElement>("input:checked")].map(e=>e.value));renderChoices();revision++;renderAll();
        });
        $(id).querySelectorAll<HTMLButtonElement>("[data-select]").forEach(button=>button.onclick=()=>{
            choices[filterScope][id]=new Set(button.dataset.select==="all"?(id==="priority"?priorities:statuses):[]);renderChoices();revision++;renderAll();
        });
        $(id).addEventListener("toggle",()=>{if($<HTMLDetailsElement>(id).open)for(const other of ["priority","status"])if(other!==id)$<HTMLDetailsElement>(other).open=false;});
    }
    document.addEventListener("pointerdown",e=>{for(const id of ["priority","status"])if(!$(id).contains(e.target as Node))$<HTMLDetailsElement>(id).open=false;});
    document.addEventListener("keydown",e=>{if(e.key==="Escape")for(const id of ["priority","status"]){const menu=$<HTMLDetailsElement>(id);if(menu.open){e.preventDefault();menu.open=false;menu.querySelector("summary")?.focus();}}});
    renderChoices();
}
function selectedSample(rows=manual()) { return rows.filter(p=>(!chartStatuses.size||chartStatuses.has(p.status))&&(!chartSubjects.size||chartSubjects.has(p.subject||"Senza ambito"))); }
function ordered(rows:Project[]) { return sortByCriteria(rows,sorting,(p,key)=>key==="priority"?priorities.indexOf(p.priority):key==="updates"?updateCounts.get(p.id)||0:key==="progress"?p.progress:(p as any)[key]||null); }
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
    $("board").innerHTML=statuses.map((status,i)=>{const group=ordered(rows.filter(p=>p.status===status));return `<article class="planner-column"><h2>${esc(status)}<span>${number(group.length)}</span></h2><div class="planner-cards" data-column="${i}">${group.length?group.map(p=>`<button class="planner-card" data-project="${p.id}"><span class="planner-meta"><span>${esc(p.subject||"Senza ambito")}</span><span class="planner-priority">${esc(p.priority)}</span></span><strong>${esc(p.title)}</strong>${p.nextStep||p.description?`<p>${esc((p.nextStep||p.description).slice(0,160))}${(p.nextStep||p.description).length>160?"…":""}</p>`:""}<small>${number(updateCounts.get(p.id)||0)} aggiornamenti · ${p.dueDate?"Scadenza "+civil(p.dueDate):"Aggiornato "+civil(p.updatedDate)}${p.progress!==null?" · "+number(p.progress)+"%":""}</small></button>`).join(""):'<p class="planner-empty">Nessun progetto</p>'}</div></article>`;}).join("");
    $("board").querySelectorAll<HTMLElement>(".planner-cards").forEach((e,i)=>e.scrollTop=scroll[i]||0);
    if(focus)$("board").querySelector<HTMLElement>(`[data-project="${focus}"]`)?.focus({preventScroll:true});
}
const columns=["title","subject","priority","status","updates","updatedDate"].map(key=>({key,label:key==="updates"?"Aggiornamenti":labels[key]}));
function renderList(rows:Project[]) {
    const table=$<HTMLTableElement>("projectsTable"), body=table.tBodies[0], parent=table.parentElement!, top=parent.scrollTop, left=parent.scrollLeft;
    const loadedCount=body.rows.length, sorted=ordered(rows);table.tHead!.rows[0].innerHTML=columns.map(()=>"<th></th>").join("");
    bindSortingHeaders(table,columns,sorting,next=>{sorting=next;renderAll();});
    body.innerHTML="";
    const append=(from:number,to:number)=>body.insertAdjacentHTML("beforeend",sorted.slice(from,to).map(p=>`<tr>${columns.map(c=>`<td>${c.key==="title"?`<button class="row-link" data-project="${p.id}">${esc(p.title)}</button>`:c.key==="updates"?number(updateCounts.get(p.id)||0):c.key.endsWith("Date")?civil((p as any)[c.key]):c.key==="progress"?(p.progress===null?"—":number(p.progress)+"%"):esc((p as any)[c.key])}</td>`).join("")}</tr>`).join(""));
    const initial=Math.min(sorted.length,Math.max(150,loadedCount));append(0,initial);continueTableOnScroll({table,total:sorted.length,initial,batch:150,append});parent.scrollTop=top;parent.scrollLeft=left;
}
function aggregation(id:string,rows:Project[]) {
    if(id==="monthChart"||id==="aypiChart"){
        const grouped=monthlyUpdates(activity,new Set(rows.map(p=>p.id)),id==="aypiChart");
        return {labels:grouped.labels,counts:grouped.labels.map((_,i)=>grouped.series[0][i]+grouped.series[1][i])};
    }
    const key=(p:Project)=>id==="statusChart"?p.status:p.subject||"Senza ambito";
    const labels=id==="statusChart"?statuses:[...new Set(rows.map(key))].sort((a,b)=>a.localeCompare(b,"it"));
    return {labels,counts:labels.map(s=>rows.filter(p=>key(p)===s).reduce((n,p)=>n+(id==="statusChart"?1:updateCounts.get(p.id)||0),0))};
}
function toggle(set:Set<string>,key:string,multiple:boolean) { const exists=set.has(key);if(!multiple)set.clear();if(!exists)set.add(key);else set.delete(key); }
function config(id:string,labels:string[],counts:number[],kind:any="bar"):any {
    const active=chartStatuses.size||chartSubjects.size, subset=aggregation(id,selectedSample()), selected=labels.map(s=>subset.counts[subset.labels.indexOf(s)]||0);
    const color=getComputedStyle(document.body).getPropertyValue("--ops-accent").trim(),horizontal=id==="subjectChart"&&kind==="bar";
    const datasets:any[]=[{label:active?"Totale":id==="statusChart"?"Progetti":"Aggiornamenti",data:counts,backgroundColor:active?"#d7e7ef":color,borderColor:active&&kind==="line"?"#b1c6d1":color,highlightValues:active?selected:undefined,highlightColor:color,highlightColors:labels.map(()=>color)}];
    if(active&&kind==="line")datasets.push({label:"Selezione",data:selected,borderColor:color,backgroundColor:color});
    const timeline=id==="monthChart"||id==="aypiChart";
    if(timeline){
        const all=monthlyUpdates(activity,new Set(manual().map(p=>p.id)),id==="aypiChart"),part=monthlyUpdates(activity,new Set(selectedSample().map(p=>p.id)),id==="aypiChart");
        const titles=id==="aypiChart"?["Commit Git","Note e modifiche AyPi"]:["AyPi","Altri progetti"];
        const colors=[color,getComputedStyle(document.body).getPropertyValue("--ops-ink").trim()];
        datasets.splice(0,datasets.length,...all.series.map((series,i)=>({label:titles[i],data:labels.map(m=>series[all.labels.indexOf(m)]||0),backgroundColor:active?"#d7e7ef":colors[i],borderColor:colors[i],highlightValues:active?labels.map(m=>part.series[i][part.labels.indexOf(m)]||0):undefined,highlightColor:colors[i]})));
    }
    return {type:kind,data:{labels,datasets},options:{responsive:true,maintainAspectRatio:false,animation:false,indexAxis:horizontal?"y":"x",plugins:{legend:{display:timeline||!!active&&kind==="line",position:"bottom"},tooltip:{callbacks:{label:(ctx:any)=>ctx.dataset.label+": "+number(Number(ctx.raw))+(active&&kind!=="line"?" · selezionati "+number(ctx.dataset.highlightValues?.[ctx.dataIndex]??selected[ctx.dataIndex]):"")}}},...(kind==="doughnut"?{}:{scales:{x:{beginAtZero:horizontal,ticks:horizontal?{precision:0}:{maxRotation:60}},y:{beginAtZero:!horizontal,ticks:horizontal?{autoSkip:false,font:{size:10}}:{precision:0}}}}),onClick:(event:any,elements:any[])=>{const key=labels[elements[0]?.index];if(!key||timeline)return;toggle(id==="statusChart"?chartStatuses:chartSubjects,key,!!(event.native?.ctrlKey||event.native?.metaKey));renderAll();}}};
}
function renderDashboard() {
    if($("dashboard").hidden)return;
    const base=manual(),rows=selectedSample(base),ids=new Set(rows.map(p=>p.id)),events=activity.filter(e=>isUpdate(e)&&ids.has(e.projectId));
    $("kpis").innerHTML=[["Progetti selezionati",rows.length],["Aggiornamenti",events.length],["Update AyPi",events.filter(e=>e.projectId==="aypi-git").length],["In corso",rows.filter(p=>p.status==="In Corso").length]].map(([label,n])=>`<article><span>${label}</span><strong>${number(Number(n))}</strong></article>`).join("");
    $("chartSelection").textContent=chartStatuses.size||chartSubjects.size?"Selezione: "+[...chartStatuses,...chartSubjects].join(", "):"Seleziona uno stato o un ambito nei grafici";
    for(const id of ["statusChart","subjectChart","monthChart","aypiChart"]) {
        const data=aggregation(id,base), kind="bar", existing=charts.get(id), next=config(id,data.labels,data.counts,kind);
        if(id==="subjectChart")$(id).parentElement!.style.minHeight=Math.max(240,data.labels.length*20)+"px";
        if(existing){existing.data=next.data;existing.options=next.options;existing.update("none");}else charts.set(id,new Chart($<HTMLCanvasElement>(id),next));
    }
    workspace.sync();
}
function renderInfo() {
    const missing=projects.filter(p=>p.status==="Completato"&&!p.completedDate).length;
    $("sourceInfo").innerHTML=`<h3>Origine dei dati</h3>${imports.length?imports.map(i=>`<p>${esc(i.source)} · foglio ${esc(i.sheet)}<br>${number(i.count)} progetti importati il ${esc(new Date(i.importedAt).toLocaleString("it-IT",{timeZone:"Europe/Rome"}))}. Il file originale non viene modificato.</p>`).join(""):'<p>Nessun file importato.</p>'}<p>${number(missing)} progetti completati senza data, presenti nei conteggi per stato. I vecchi aggiornamenti non presenti nell'Excel non possono essere ricostruiti; lo storico dettagliato parte dall'importazione.</p>`;
}
function renderAll() {updateCounts=projectUpdateCounts(activity);const rows=selectedSample();$("resultCount").textContent=number(rows.length)+" / "+number(projects.length)+" progetti";renderBoard(rows);renderList(rows);renderDashboard();renderInfo();}
function resetCharts() {chartStatuses.clear();chartSubjects.clear();renderAll();}
async function load() {
    if(loading)return;loading=true;$<HTMLButtonElement>("refresh").disabled=true;message("Caricamento dei progetti…");
    try {const result=await call("work-planner-load");if(!Array.isArray(result.activity))throw Error("Aggiornare il backend per visualizzare gli aggiornamenti della dashboard.");projects=result.projects;imports=result.imports;activity=result.activity;loaded=true;revision++;subjects();renderAll();message(result.syncWarning||(projects.length?"":"L'archivio è vuoto. Importa il tuo programma Excel oppure crea il primo progetto."));return true;}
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
        if(result.activity&&!activity.some(e=>e.id===result.activity.id))activity.push(result.activity);revision++;populate(result.project);subjects();renderAll();void loadHistory(result.project.id);$<HTMLButtonElement>("importExcel").disabled=projects.some(p=>p.id!=="aypi-git");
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
for(const id of ["search","subject"])$(id).addEventListener(id==="search"?"input":"change",()=>{revision++;renderAll();});
$("resetFilters").onclick=()=>{for(const id of ["search","subject"])($<HTMLInputElement>(id)).value="";choices[filterScope]=defaultChoices(filterScope==="list");renderChoices();resetCharts();};
document.addEventListener("click",e=>{const target=(e.target as HTMLElement).closest<HTMLElement>("[data-project]");if(target)void openProject(target.dataset.project);});
document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach(b=>b.onclick=()=>{view=b.dataset.view!;filterScope=view==="list"?"list":"common";renderChoices();for(const id of ["board","dashboard","list","info"])$(id).hidden=id!==view;$("chartActions").hidden=view!=="dashboard";document.querySelectorAll("[data-view]").forEach(e=>e.classList.toggle("active",(e as HTMLElement).dataset.view===view));renderAll();});
window.addEventListener("beforeunload",e=>{if(dirty||saving||importing){e.preventDefault();e.returnValue="";}});
bindChoices();void load();
