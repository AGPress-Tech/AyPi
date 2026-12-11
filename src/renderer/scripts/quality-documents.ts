import { renderQualityDocumentHistory } from "../modules/quality-document-history";
import { continueTableOnScroll, appendTableHtml } from "../modules/table-scroll-loader";
import { installRememberedLogins, rememberSuccessfulLogin } from "../modules/remembered-login";
import { qualityDocumentCategories, qualityCategoryLabel } from "../../main/modules/quality-documents/classification";
import { bindSortingHeaders, updateSortingBar } from "../modules/table-sorting";
import { sortByCriteria, SortCriterion } from "../../main/modules/analysis-sorting";
import { confirmDiscardChanges } from "../modules/confirm-discard";
import { installDialogFocusRecovery } from "../modules/dialog-focus-recovery";
import { installQualityFooterSettings } from "../modules/quality-footer-settings";
const ipc = require("electron").ipcRenderer;
const $ = (id: string) => document.getElementById(id) as any;
const esc = (v: any) => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]!);
const date = (s: string) => s ? s.split("-").reverse().join("/") : "—";
const categories = qualityDocumentCategories;
let items:any[]=[], actor="", selected:any=null, mode="save", baseline="", busy=false;
let sort: SortCriterion[] = [{key:"code",direction:"asc"}];
const sortColumns=[{key:"code",label:"Documento"},{key:"title",label:"Denominazione"},{key:"category",label:"Tipologia"},{key:"edition",label:"Edizione"},{key:"date",label:"Data"},{key:"issuedBy",label:"Emissione"},{key:"approvedBy",label:"Approvazione"},{key:"destination",label:"Collegamento"},{key:"state",label:"Stato"},{key:"inUse",label:"In uso"},{key:"notes",label:"Note"}];
let groups: Record<string,string[]> = {};
let admin = false;
function syncAdmin() {
    $("admin").textContent=admin?"Esci admin":"Admin";
    $("admin").setAttribute("aria-pressed",String(admin));
    $("admin").title=admin?"Correzioni senza nuova voce nello storico. Clic per uscire.":"Abilita correzioni amministrative";
    document.body.classList.toggle("quality-admin-active",admin);
}
let modules: {id:string;label:string;available:boolean}[]=[];
const connectionLabel=(item:any)=>item.destinationType==="module"?"Collegato interno":item.destinationType==="network"?"Collegato esterno":item.destinationType==="instruction"?"Collegato interno · istruzione":"Non collegato";
const connectionCell=(item:any)=>!item.archived && ["module","network","instruction"].includes(item.destinationType)
    ? `<button type="button" class="document-link" data-action="open" aria-label="${esc(connectionLabel(item))}: apri ${esc(item.code)}">${esc(connectionLabel(item))}</button>`
    : esc(connectionLabel(item));
installRememberedLogins();
installDialogFocusRecovery();
const complete = (v:any) => [v.edition,v.date,v.issuedBy,v.approvedBy].every(Boolean) && !v.title.startsWith("Denominazione da completare");
const documentState=(item:any)=>item.archived?"Archiviato":complete(item)?"Completo":"Da completare";
const api = async(action:string,p:any={})=>{const r=await ipc.invoke("quality-request",{action,...p});if(!r.ok)throw Error(r.error || "Operazione non riuscita.");return r;};
const openFooterSettings=installQualityFooterSettings(api);
async function action(fn:()=>Promise<void>, error="status") { if(busy)return; busy=true; try { $(error).textContent="";await fn(); }catch(e){$(error).textContent=(e as Error).message;}finally{busy=false;} }
type TablePosition = {top:number;left:number;loaded:number;anchors:{id:string;offset:number}[]};
function captureTablePosition(excludeId?: string): TablePosition {
    const table=$("documents") as HTMLTableElement,container=table.closest<HTMLElement>(".table-scroll")!;
    const viewport=container.getBoundingClientRect(),top=viewport.top+container.clientTop+(table.tHead?.getBoundingClientRect().height || 0);
    const rows=[...table.querySelectorAll<HTMLTableRowElement>("tbody tr[data-id]")];
    return {top:container.scrollTop,left:container.scrollLeft,loaded:rows.length,anchors:rows.flatMap(row=>{
        const rect=row.getBoundingClientRect();return row.dataset.id!==excludeId && rect.bottom>top && rect.top<viewport.bottom?[{id:row.dataset.id!,offset:rect.top-top}]:[];
    })};
}
function restoreTablePosition(position: TablePosition) {
    const table=$("documents") as HTMLTableElement,container=table.closest<HTMLElement>(".table-scroll")!;
    container.scrollLeft=position.left;container.scrollTop=position.top;
    const rows=new Map([...table.querySelectorAll<HTMLTableRowElement>("tbody tr[data-id]")].map(row=>[row.dataset.id!,row]));
    for(const anchor of position.anchors){
        const row=rows.get(anchor.id);if(!row)continue;
        const top=container.getBoundingClientRect().top+container.clientTop+(table.tHead?.getBoundingClientRect().height || 0);
        container.scrollTop+=row.getBoundingClientRect().top-top-anchor.offset;
        break;
    }
}
function render(position?: TablePosition) {
    items=items.map(item=>({...item,category:qualityCategoryLabel(item.category)}));
    const search=$("search").value.trim().toLocaleLowerCase("it"), category=$("category").value,state=$("state").value,usage=$("usage").value;
    const filtered=sortByCriteria(items.filter(v=>(usage==="all" || (usage==="in-use" ? v.inUse!==false : v.inUse===false)) && (!search || `${v.code} ${v.title} ${v.notes || ""}`.toLocaleLowerCase("it").includes(search)) && (!category || category===v.category) && (state==="all" || (state==="archived" ? v.archived : !v.archived && (state!=="incomplete" || !complete(v))))),sort,(item,key)=>{
        if(key==="destination")return connectionLabel(item);
        if(key==="state")return documentState(item);
        if(key==="inUse")return item.inUse!==false?1:0;
        return item[key] === "" ? null : item[key];
    });
    $("count").textContent=`${filtered.length} documenti`;
    $("documents").querySelector("tbody").innerHTML="";
    const append=(from:number,to:number)=>appendTableHtml($("documents"),`<tbody>${filtered.slice(from,to).map(v=>`<tr data-id="${esc(v.id)}" tabindex="0" aria-label="${esc(v.code)} ${esc(v.title)}"><td>${esc(v.code)}</td><td>${esc(v.title)}</td><td>${esc(v.category)}</td><td>${esc(v.edition) || "—"}</td><td>${date(v.date)}</td><td>${esc(v.issuedBy) || "—"}</td><td>${esc(v.approvedBy) || "—"}</td><td>${connectionCell(v)}</td><td><span class="badge ${!complete(v) && !v.archived?"incomplete":""}">${esc(documentState(v))}</span></td><td class="usage-cell"><input type="checkbox" data-usage ${v.inUse!==false?"checked":""} ${v.archived?"disabled":""} aria-label="${esc(v.code)}: ${v.inUse!==false?"In uso":"In disuso"}" title="${v.inUse!==false?"In uso":"In disuso"}"></td><td class="notes-cell">${esc(v.notes)}</td></tr>`).join("")}</tbody>`);
    const anchorIndex=position?.anchors.map(anchor=>filtered.findIndex(item=>item.id===anchor.id)).find(index=>index>=0) ?? -1;
    const initial=Math.min(filtered.length,Math.max(100,position?.loaded || 0,anchorIndex>=0?anchorIndex+50:0));
    append(0,initial);
    if(!filtered.length)$("documents").querySelector("tbody").innerHTML='<tr><td colspan="11">Nessun documento. Usa Nuovo documento per aggiungere una voce.</td></tr>';
    continueTableOnScroll({table:$("documents"),total:filtered.length,initial,batch:100,append});
    const resort=(next: SortCriterion[])=>{sort=next;render();};
    bindSortingHeaders($("documents"),sortColumns,sort,resort);
    updateSortingBar($("documents"),sortColumns,sort,resort);
    if(position)restoreTablePosition(position);
}
async function refresh(position?: TablePosition){const r=await api("list");position ??= captureTablePosition();items=r.items;modules=r.modules || [];render(position);}
function dirty(){return $("editDialog").open && baseline!==JSON.stringify(collect());}
function collect(){return {...selected,...Object.fromEntries(Array.from($("fields").querySelectorAll("[name]")).map((el:any)=>[el.name,el.type==="checkbox"?el.checked:el.value]))};}
async function closeEdit(){if(dirty()&&!await confirmDiscardChanges())return;$("editDialog").close();}
function destinationFields() {
    const host=document.createElement("div");host.className="wide destination-fields";
    const choices=[["none","Nessun collegamento"],["network","Percorso di rete"],["module","Modulo AyPi"],["instruction","Istruzione scritta in AyPi"]];
    host.innerHTML=`<label>Collegamento<select name="destinationType">${choices.map(([value,label])=>`<option value="${value}" ${value===(selected.destinationType || "none")?"selected":""}>${label}</option>`).join("")}</select></label><div data-destination-value></div>`;
    const description=$("fields").querySelector('[name="description"]')?.closest("label");
    if(description)description.before(host);else $("fields").append(host);
    const selector=host.querySelector<HTMLSelectElement>("select")!,target=host.querySelector<HTMLElement>("[data-destination-value]")!;
    const paint=(value="")=>{
        if(selector.value==="module")target.innerHTML=`<label>Modulo interno<select name="destinationValue" required><option value="">Seleziona modulo</option>${modules.map(m=>`<option value="${esc(m.id)}" ${m.id===value?"selected":""}>${esc(m.label)}${m.available?"":" (non abilitato sulla postazione)"}</option>`).join("")}</select></label>`;
        else if(selector.value==="network")target.innerHTML=`<label>Percorso di rete<input name="destinationValue" required value="${esc(value)}" placeholder="\\\\server\\cartella\\documento"></label><div class="actions"><button type="button" data-browse-path>Seleziona file</button><button type="button" data-browse-folder>Seleziona cartella</button></div>`;
        else target.innerHTML=selector.value==="instruction"?"<p>Dopo il salvataggio, usa Apri nel registro per scrivere e formattare il documento nell’editor interno.</p>":"";
        for(const button of target.querySelectorAll<HTMLButtonElement>("button"))button.onclick=()=>void action(async()=>{const r=await api("browse-path",{folder:button.hasAttribute("data-browse-folder")});if(!r.canceled)target.querySelector<HTMLInputElement>("input")!.value=r.path;},"editError");
    };
    selector.onchange=()=>paint();paint(selected.destinationValue || "");
}
function edit(id?:string,operation="save"){
    selected=items.find(v=>v.id===id) || {};mode=operation;
    const correction=admin && selected.id && operation==="save";
    $("editTitle").textContent=operation==="archive"?`Elimina (archivia) ${selected.code}`:operation==="restore"?`Ripristina ${selected.code}`:selected.id?`Modifica ${selected.code}`:"Nuovo documento";
    const field=(name:string,label:string,type="text",required=false,wide=false)=>`<label class="${wide?"wide":""}">${label}${required?" *":""}${type==="textarea"?`<textarea name="${name}" ${required?"required":""}>${esc(selected[name])}</textarea>`:`<input name="${name}" type="${type}" value="${esc(selected[name])}" ${required?"required":""} ${name==="code"&&selected.id?"readonly":""}>`}</label>`;
    $("fields").innerHTML=(operation==="save"?field("code","Codice documento","text",true)+field("title","Denominazione","text",true)+`<label>Tipologia *<select name="category" required>${[...new Set([...categories,selected.category].filter(Boolean))].map(v=>`<option ${v===selected.category?"selected":""}>${esc(v)}</option>`).join("")}</select></label>`+field("edition","Edizione (anche «elettronico»)")+field("date","Data di emissione","date")+field("issuedBy","Firma emissione / sigla")+field("approvedBy","Firma approvazione / sigla")+field("notes","Note","textarea",false,true):'<p class="wide">Il documento e tutte le versioni precedenti restano conservati nello storico.</p>')+field("description",operation==="save"?"Cosa è stato modificato / inserito":"Descrizione dell’operazione","textarea",false,true)+field("reason","Perché (motivazione)","textarea",false,true);
    if(operation==="save"){
        const usage=document.createElement("label");usage.className="usage-toggle";
        usage.innerHTML=`<input type="checkbox" name="inUse" ${selected.inUse!==false?"checked":""}>Modulo in uso`;
        $("fields").querySelector('[name="notes"]').closest("label").before(usage);
    }
    if(correction){for(const name of ["description","reason"])$("fields").querySelector(`[name="${name}"]`).closest("label").remove();$("fields").querySelector('[name="code"]').readOnly=false;}
    $("correctionNotice").hidden=!correction;$("save").textContent=correction?"Salva correzione":"Salva e registra nello storico";
    if(operation==="save")destinationFields();$("editError").textContent="";$("editDialog").showModal();baseline=JSON.stringify(collect());
}
let disposeHistory:()=>void=()=>{};
async function history(id:string){const r=await api("history",{id});const item=items.find(v=>v.id===id);$("historyTitle").textContent=`Storico revisioni · ${item.code} · ${item.title}`;disposeHistory();disposeHistory=renderQualityDocumentHistory($("historyBody"),r.items);$("historyDialog").showModal();}
$("historyDialog").addEventListener("close",()=>{disposeHistory();disposeHistory=()=>{};$("historyBody").replaceChildren();});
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
$("loginForm").onsubmit=(e:Event)=>{e.preventDefault();void action(async()=>{const department=$("loginDepartment").value; const r=await api("login",{name:$("loginEmployee").value});actor=r.actor;items=r.items;modules=r.modules || [];void rememberSuccessfulLogin(actor,department);$("actor").textContent=actor;$("loginDialog").close();$("registry").hidden=false;for(const id of ["new","admin","footerSettings","refresh","info"])$(id).disabled=false;render();},"loginError");};
$("close").onclick=()=>ipc.send("quality-close");
$("new").onclick=()=>edit();$("refresh").onclick=()=>void action(refresh);
$("info").onclick=()=>$("infoDialog").showModal();$("source").onclick=()=>void action(async()=>{await api("source");});
$("footerSettings").onclick=()=>void action(openFooterSettings);
for(const id of ["search","category","state","usage"])$(id).addEventListener(id==="search"?"input":"change",()=>render());
$("category").innerHTML+=[...categories].map(v=>`<option>${v}</option>`).join("");
$("documents").onclick=(e:Event)=>{const button=(e.target as Element).closest<HTMLElement>("[data-action]"),row=button?.closest<HTMLElement>("[data-id]");if(button&&row)void action(()=>command(button.dataset.action!,row.dataset.id!));};
$("documents").addEventListener("change",(e:Event)=>{
    const checkbox=e.target as HTMLInputElement;if(!checkbox.matches("[data-usage]"))return;
    const item=items.find(v=>v.id===checkbox.closest<HTMLElement>("[data-id]")?.dataset.id),inUse=checkbox.checked;
    if(!item)return;checkbox.checked=item.inUse!==false;
    void action(async()=>{
        edit(item.id);const fields=$("fields") as HTMLElement;fields.querySelector<HTMLInputElement>('[name="inUse"]')!.checked=inUse;
        const description=fields.querySelector<HTMLTextAreaElement>('[name="description"]');
        if(description)description.value=inUse?"Modulo impostato in uso":"Modulo impostato in disuso";
        fields.querySelector<HTMLTextAreaElement>('[name="notes"]')!.focus();
    });
});
$("documents").addEventListener("keydown",(e:KeyboardEvent)=>{if(e.key!=="ContextMenu"&&!(e.shiftKey&&e.key==="F10"))return;const row=(e.target as Element).closest<HTMLElement>("[data-id]");if(row){e.preventDefault();row.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}));}});
$("documents").oncontextmenu=(e:MouseEvent)=>{const row=(e.target as Element).closest<HTMLElement>("[data-id]");if(row){e.preventDefault();void action(async()=>{const item=items.find(v=>v.id===row.dataset.id);await api("context",{id:item.id,archived:item.archived});});}};
ipc.on("quality-command",(_e:any,p:any)=>void action(()=>command(p.action,p.id)));
$("editForm").onsubmit=(e:Event)=>{e.preventDefault();void action(async()=>{const correction=admin && selected.id && mode==="save",position=captureTablePosition(selected.id);await api(mode,{item:collect()});$("editDialog").close();await refresh(position);$("status").textContent=correction?"Correzione salvata senza nuova voce nello storico.":"Operazione registrata nello storico.";},"editError");};
$("admin").onclick=()=>void action(async()=>{if(admin){await api("admin-exit");admin=false;syncAdmin();return;}$("qualityAdminPassword").value="";$("adminError").textContent="";$("adminDialog").showModal();$("qualityAdminPassword").focus();});
$("adminForm").onsubmit=(e:Event)=>{e.preventDefault();void action(async()=>{await api("admin-login",{password:$("qualityAdminPassword").value});admin=true;$("qualityAdminPassword").value="";$("adminDialog").close();syncAdmin();},"adminError");};
$("adminDialog").addEventListener("close",()=>{$("qualityAdminPassword").value="";});
document.querySelectorAll("[data-close]").forEach((button:any)=>button.onclick=()=>{if(button.dataset.close==="editDialog")closeEdit();else if(button.dataset.close==="loginDialog")ipc.send("quality-close");else $(button.dataset.close).close();});
$("editDialog").addEventListener("cancel",(e:Event)=>{e.preventDefault();closeEdit();});
window.addEventListener("beforeunload",(e)=>{if(dirty()){e.preventDefault();e.returnValue=false;}});
$("loginDialog").addEventListener("cancel",(e:Event)=>{e.preventDefault();ipc.send("quality-close");});
void action(async()=>{$("loginDialog").showModal();await employees();},"loginError");
