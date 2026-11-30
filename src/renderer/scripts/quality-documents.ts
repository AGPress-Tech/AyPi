import { continueTableOnScroll, appendTableHtml } from "../modules/table-scroll-loader";
import { installRememberedLogins, rememberSuccessfulLogin } from "../modules/remembered-login";
import { qualityDocumentCategories, qualityCategoryLabel } from "../../main/modules/quality-documents/classification";
const ipc = require("electron").ipcRenderer;
const $ = (id: string) => document.getElementById(id) as any;
const esc = (v: any) => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]!);
const date = (s: string) => s ? s.split("-").reverse().join("/") : "—";
const categories = qualityDocumentCategories;
let items:any[]=[], actor="", selected:any=null, mode="save", baseline="", sort="code", direction=1, busy=false;
let groups: Record<string,string[]> = {};
let modules: {id:string;label:string;available:boolean}[]=[];
const connectionLabel=(item:any)=>item.destinationType==="module"?(modules.find(m=>m.id===item.destinationValue)?.label || item.destinationValue):item.destinationType==="network"?item.destinationValue:item.destinationType==="instruction"?"Istruzione scritta":item.destinationType==="planned"?`Da creare: ${item.destinationValue}`:"Non collegato";
installRememberedLogins();
const complete = (v:any) => [v.edition,v.date,v.issuedBy,v.approvedBy].every(Boolean) && !v.title.startsWith("Denominazione da completare");
const api = async(action:string,p:any={})=>{const r=await ipc.invoke("quality-request",{action,...p});if(!r.ok)throw Error(r.error || "Operazione non riuscita.");return r;};
async function action(fn:()=>Promise<void>, error="status") { if(busy)return; busy=true; try { $(error).textContent="";await fn(); }catch(e){$(error).textContent=(e as Error).message;}finally{busy=false;} }
function render() {
    items=items.map(item=>({...item,category:qualityCategoryLabel(item.category)}));
    const search=$("search").value.trim().toLocaleLowerCase("it"), category=$("category").value,state=$("state").value;
    const filtered=items.filter(v=>(!search || `${v.code} ${v.title}`.toLocaleLowerCase("it").includes(search)) && (!category || category===v.category) && (state==="all" || (state==="archived" ? v.archived : !v.archived && (state!=="incomplete" || !complete(v))))).sort((a,b)=>String(a[sort] || "").localeCompare(String(b[sort] || ""),"it",{numeric:true})*direction);
    $("count").textContent=`${filtered.length} documenti`;
    $("documents").querySelector("tbody").innerHTML="";
    const append=(from:number,to:number)=>appendTableHtml($("documents"),`<tbody>${filtered.slice(from,to).map(v=>`<tr data-id="${esc(v.id)}"><td>${esc(v.code)}</td><td>${esc(v.title)}</td><td>${esc(v.category)}</td><td>${esc(v.edition) || "—"}</td><td>${date(v.date)}</td><td>${esc(v.issuedBy) || "—"}</td><td>${esc(v.approvedBy) || "—"}</td><td title="${esc(connectionLabel(v))}">${esc(connectionLabel(v))}${!v.archived && ["module","network","instruction"].includes(v.destinationType)?'<br><button data-action="open">Apri</button>':""}</td><td><span class="badge ${!complete(v) && !v.archived?"incomplete":""}">${v.archived?"Archiviato":complete(v)?"Completo":"Da completare"}</span></td><td><button data-action="${v.archived?"restore":"edit"}">${v.archived?"Ripristina":"Modifica"}</button><button data-action="history">Storico</button>${v.archived?"":'<button data-action="archive">Elimina</button>'}</td></tr>`).join("")}</tbody>`);
    append(0,Math.min(100,filtered.length));
    if(!filtered.length)$("documents").querySelector("tbody").innerHTML='<tr><td colspan="10">Nessun documento. Usa Importa Excel per caricare l’elenco di certificazione oppure Nuovo documento.</td></tr>';
    continueTableOnScroll({table:$("documents"),total:filtered.length,initial:Math.min(100,filtered.length),batch:100,append});
}
async function refresh(){const r=await api("list");items=r.items;modules=r.modules || [];render();}
function dirty(){return $("editDialog").open && baseline!==JSON.stringify(collect());}
function collect(){return {...selected,...Object.fromEntries(Array.from($("fields").querySelectorAll("[name]")).map((el:any)=>[el.name,el.value]))};}
function closeEdit(){if(dirty()&&!confirm("Scartare le modifiche non salvate?"))return;$("editDialog").close();}
function destinationFields() {
    const host=document.createElement("div");host.className="wide destination-fields";
    const choices=[["none","Nessun collegamento"],["network","Percorso di rete"],["module","Modulo AyPi"],["instruction","Istruzione scritta in AyPi"],["planned","Modulo AyPi da creare"]];
    host.innerHTML=`<label>Collegamento<select name="destinationType">${choices.map(([value,label])=>`<option value="${value}" ${value===(selected.destinationType || "none")?"selected":""}>${label}</option>`).join("")}</select></label><div data-destination-value></div>`;
    const description=$("fields").querySelector('[name="description"]').closest("label");description.before(host);
    const selector=host.querySelector<HTMLSelectElement>("select")!,target=host.querySelector<HTMLElement>("[data-destination-value]")!;
    const paint=(value="")=>{
        if(selector.value==="module")target.innerHTML=`<label>Modulo interno<select name="destinationValue" required><option value="">Seleziona modulo</option>${modules.map(m=>`<option value="${esc(m.id)}" ${m.id===value?"selected":""}>${esc(m.label)}${m.available?"":" (non abilitato sulla postazione)"}</option>`).join("")}</select></label>`;
        else if(selector.value==="network")target.innerHTML=`<label>Percorso di rete<input name="destinationValue" required value="${esc(value)}" placeholder="\\\\server\\cartella\\documento"></label><div class="actions"><button type="button" data-browse-path>Seleziona file</button><button type="button" data-browse-folder>Seleziona cartella</button></div>`;
        else if(selector.value==="planned")target.innerHTML=`<label>Nome del modulo da creare<input name="destinationValue" required value="${esc(value)}"></label>`;
        else target.innerHTML=selector.value==="instruction"?"<p>Dopo il salvataggio, usa Apri nel registro per scrivere e formattare il documento nell’editor interno.</p>":"";
        for(const button of target.querySelectorAll<HTMLButtonElement>("button"))button.onclick=()=>void action(async()=>{const r=await api("browse-path",{folder:button.hasAttribute("data-browse-folder")});if(!r.canceled)target.querySelector<HTMLInputElement>("input")!.value=r.path;},"editError");
    };
    selector.onchange=()=>paint();paint(selected.destinationValue || "");
}
function edit(id?:string,operation="save"){
    selected=items.find(v=>v.id===id) || {};mode=operation;
    $("editTitle").textContent=operation==="archive"?`Elimina (archivia) ${selected.code}`:operation==="restore"?`Ripristina ${selected.code}`:selected.id?`Modifica ${selected.code}`:"Nuovo documento";
    const field=(name:string,label:string,type="text",required=false,wide=false)=>`<label class="${wide?"wide":""}">${label}${required?" *":""}${type==="textarea"?`<textarea name="${name}" ${required?"required":""}>${esc(selected[name])}</textarea>`:`<input name="${name}" type="${type}" value="${esc(selected[name])}" ${required?"required":""} ${name==="code"&&selected.id?"readonly":""}>`}</label>`;
    $("fields").innerHTML=(operation==="save"?field("code","Codice documento","text",true)+field("title","Denominazione","text",true)+`<label>Tipologia *<select name="category" required>${[...new Set([...categories,selected.category].filter(Boolean))].map(v=>`<option ${v===selected.category?"selected":""}>${esc(v)}</option>`).join("")}</select></label>`+field("edition","Edizione (anche «elettronico»)")+field("date","Data di emissione","date")+field("issuedBy","Firma emissione / sigla")+field("approvedBy","Firma approvazione / sigla")+field("notes","Note","textarea",false,true):'<p class="wide">Il documento e tutte le versioni precedenti restano conservati nello storico.</p>')+field("description",operation==="save"?"Cosa è stato modificato / inserito":"Descrizione dell’operazione","textarea",true,true)+field("reason","Perché (motivazione)","textarea",true,true);
    if(operation==="save")destinationFields();$("editError").textContent="";$("editDialog").showModal();baseline=JSON.stringify(collect());
}
async function history(id:string){const r=await api("history",{id});const item=items.find(v=>v.id===id);$("historyTitle").textContent=`Storico revisioni · ${item.code} · ${item.title}`;$("historyBody").innerHTML=r.items.map((v:any)=>{
    const fields=[['title','Denominazione'],['category','Tipologia'],['edition','Edizione'],['date','Data emissione'],['issuedBy','Emissione'],['approvedBy','Approvazione'],['notes','Note'],['destinationType','Tipo collegamento'],['destinationValue','Destinazione'],['instructionHtml','Testo istruzione'],['archived','Archiviato']];
    const changes=fields.filter(([k])=>!v.before || v.before[k]!==v.after[k]);
    return `<article class="history-entry"><h3>Versione ${v.after.revision} · ${esc(v.actor)} · ${esc(new Date(v.at).toLocaleString("it-IT",{timeZone:"Europe/Rome"}))}</h3><p><strong>Cosa:</strong> ${esc(v.description)}<br><strong>Perché:</strong> ${esc(v.reason)}</p><table><thead><tr><th>Campo</th><th>Prima</th><th>Dopo</th></tr></thead><tbody>${changes.map(([k,label])=>`<tr><td>${label}</td><td>${esc(v.before?.[k] ?? "—")}</td><td>${esc(v.after[k])}</td></tr>`).join("")}</tbody></table>${v.after.source?`<p>Fonte: ${esc(v.after.source)}</p>`:""}</article>`;
}).join("") || "Nessuna revisione.";$("historyDialog").showModal();}
async function command(actionName:string,id:string){if(actionName==="open")await api("open",{id});else if(actionName==="history")await history(id);else edit(id,actionName==="edit"?"save":actionName);}
function loginEmployees() {
    $("loginEmployee").innerHTML = '<option value="">Seleziona dipendente</option>' +
        (groups[$("loginDepartment").value] || []).map(name => `<option>${esc(name)}</option>`).join("");
}
async function employees() {
    const r = await api("employees");
    groups = r.groups;
    $("loginDepartment").innerHTML = Object.keys(groups).sort((a,b) => a.localeCompare(b,"it")).map(department => `<option>${esc(department)}</option>`).join("");
    loginEmployees();
}
$("loginDepartment").onchange = loginEmployees;
$("loginClose").onclick = () => ipc.send("quality-close");
$("loginRetry").onclick=()=>void action(employees,"loginError");
$("loginForm").onsubmit=(e:Event)=>{e.preventDefault();void action(async()=>{const department=$("loginDepartment").value; const r=await api("login",{name:$("loginEmployee").value});actor=r.actor;items=r.items;void rememberSuccessfulLogin(actor,department);$("actor").textContent=actor;$("loginDialog").close();$("registry").hidden=false;render();},"loginError");};
$("home").onclick=()=>ipc.send("quality-home");
$("close").onclick=()=>ipc.send("quality-close");
$("new").onclick=()=>edit();$("refresh").onclick=()=>void action(refresh);
$("info").onclick=()=>$("infoDialog").showModal();$("source").onclick=()=>void action(async()=>{await api("source");});
for(const id of ["search","category","state"])$(id).addEventListener(id==="search"?"input":"change",render);
$("category").innerHTML+=[...categories].map(v=>`<option>${v}</option>`).join("");
document.querySelectorAll("[data-sort]").forEach((button:any)=>button.onclick=()=>{const key=button.dataset.sort;direction=sort===key?-direction:1;sort=key;render();document.querySelectorAll("[data-sort]").forEach((b:any)=>b.closest("th").setAttribute("aria-sort",b===button?(direction===1?"ascending":"descending"):"none"));});
$("documents").onclick=(e:Event)=>{const button=(e.target as Element).closest<HTMLElement>("[data-action]"),row=button?.closest<HTMLElement>("[data-id]");if(button&&row)void action(()=>command(button.dataset.action!,row.dataset.id!));};
$("documents").oncontextmenu=(e:MouseEvent)=>{const row=(e.target as Element).closest<HTMLElement>("[data-id]");if(row){e.preventDefault();void action(async()=>{const item=items.find(v=>v.id===row.dataset.id);await api("context",{id:item.id,archived:item.archived});});}};
ipc.on("quality-command",(_e:any,p:any)=>void action(()=>command(p.action,p.id)));
$("editForm").onsubmit=(e:Event)=>{e.preventDefault();void action(async()=>{await api(mode,{item:collect()});$("editDialog").close();await refresh();$("status").textContent="Operazione registrata nello storico.";},"editError");};
document.querySelectorAll("[data-close]").forEach((button:any)=>button.onclick=()=>{if(button.dataset.close==="editDialog")closeEdit();else if(button.dataset.close==="loginDialog")ipc.send("quality-close");else $(button.dataset.close).close();});
$("editDialog").addEventListener("cancel",(e:Event)=>{e.preventDefault();closeEdit();});
window.addEventListener("beforeunload",(e)=>{if(dirty()){e.preventDefault();e.returnValue=false;}});
$("import").onclick=()=>{$("importPreview").innerHTML="";$("importReason").value="";$("importError").textContent="";$("confirmImport").disabled=true;$("importDialog").showModal();};
async function preview(browse=false){const r=await api("preview-import",{browse});if(r.canceled)return;$("importPreview").innerHTML=`<p>${r.items.length} documenti · ${esc(r.source)}</p><p>${Object.entries(r.counts || {}).map(([category,count])=>`${esc(category)}: ${count}`).join(" · ")}</p>${r.warnings?.length?`<details><summary>${r.warnings.length} voci con dati mancanti nel file sorgente</summary><ul>${r.warnings.map((warning:string)=>`<li>${esc(warning)}</li>`).join("")}</ul></details>`:""}<table><thead><tr><th>Codice</th><th>Denominazione</th><th>Tipologia</th><th>Edizione</th></tr></thead><tbody>${r.items.map((v:any)=>`<tr><td>${esc(v.code)}</td><td>${esc(v.title)}</td><td>${esc(v.category)}</td><td>${esc(v.edition) || "Da completare"}</td></tr>`).join("")}</tbody></table>`;$("confirmImport").disabled=false;}
$("loadDefault").onclick=()=>void action(()=>preview(),"importError");$("browse").onclick=()=>void action(()=>preview(true),"importError");
$("confirmImport").onclick=()=>void action(async()=>{if(!$("importReason").value.trim())throw Error("Inserire la motivazione dell’importazione.");const r=await api("import",{reason:$("importReason").value});$("importDialog").close();await refresh();$("status").textContent=`Importati ${r.imported} documenti; ${r.skipped} già presenti conservati.`;},"importError");

$("loginDialog").addEventListener("cancel",(e:Event)=>{e.preventDefault();ipc.send("quality-close");});
void action(async()=>{$("loginDialog").showModal();await employees();},"loginError");
