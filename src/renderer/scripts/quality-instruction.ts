import { createQualityRichEditor } from "../modules/quality-rich-editor";
import { installRememberedLogins,rememberSuccessfulLogin } from "../modules/remembered-login";
import { confirmDiscardChanges } from "../modules/confirm-discard";
import { installDialogFocusRecovery } from "../modules/dialog-focus-recovery";
const ipc=require("electron").ipcRenderer;
const $=(id:string)=>document.getElementById(id) as any;
const esc=(value:unknown)=>String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]!);
let item:any=null,actor="",canEdit=false,admin=false,editing=false,busy=false,baseline="",operation="save",saveBaseline="",pendingLogin="edit",groups:Record<string,string[]>={};
const editor=createQualityRichEditor($("richDocument"),$("richToolbar"),()=>sync());
installRememberedLogins();
installDialogFocusRecovery();
const api=async(action:string,p:any={})=>{const r=await ipc.invoke("quality-instruction-request",{action,...p});if(!r.ok)throw Error(r.error || "Operazione non riuscita.");return r;};
const saveFields=()=>Object.fromEntries(Array.from($("saveForm").querySelectorAll("[name]")).map((input:any)=>[input.name,input.value]));
const dirty=()=> (editing && editor.getHTML()!==baseline) || ($("saveDialog").open && JSON.stringify(saveFields())!==saveBaseline);
async function work(fn:()=>Promise<void>,error="status"){if(busy)return;busy=true;sync();try{$(error).textContent="";await fn();}catch(e){$(error).textContent=(e as Error).message;}finally{busy=false;sync();}}
function sync(){
    $("edit").hidden=editing || !canEdit;$("archive").hidden=!canEdit;$("save").hidden=$("cancel").hidden=!editing;$("richToolbar").hidden=!editing;
    for(const id of ["edit","save","archive","history","print","confirmSave"])$(id).disabled=busy || !item;
    $("print").disabled=busy || !item || editing || editor.isEmpty;
    $("emptyState").hidden=editing || !editor.isEmpty;
}
async function load(){const r=await api("load");item=r.item;actor=r.actor;canEdit=r.canEdit;admin=!!r.admin;editor.commands.setContent(item.instructionHtml || "<p></p>");baseline=editor.getHTML();$("instructionTitle").textContent=`${item.code} · ${item.title}`;$("metadata").textContent=`Edizione ${item.edition || "da definire"} · Versione ${item.revision}${item.date?" · "+item.date.split("-").reverse().join("/"):""}${actor?" · "+actor:""}${admin?" · Admin: correzioni senza storico":""}`;sync();}
function startEditing(){editing=true;editor.setEditable(true);baseline=editor.getHTML();sync();editor.commands.focus("end");}
async function login(){const r=await api("employees");groups=r.groups;$("loginDepartment").innerHTML=Object.keys(groups).map(v=>`<option>${esc(v)}</option>`).join("");loginEmployees();}
function loginEmployees(){$("loginEmployee").innerHTML='<option value="">Seleziona dipendente</option>'+(groups[$("loginDepartment").value] || []).map(v=>`<option>${esc(v)}</option>`).join("");}
async function authorize(next="edit"){if(actor)return true;pendingLogin=next;$("loginDialog").showModal();await login();return false;}
$("edit").onclick=()=>void work(async()=>{if(await authorize()){await load();startEditing();}});
$("loginDepartment").onchange=loginEmployees;$("loginRetry").onclick=()=>void work(login,"loginError");
$("loginClose").onclick=()=>$("loginDialog").close();
$("loginForm").onsubmit=(e:Event)=>{e.preventDefault();void work(async()=>{const r=await api("login",{name:$("loginEmployee").value});actor=r.actor;void rememberSuccessfulLogin(actor,$("loginDepartment").value);$("loginDialog").close();await load();if(pendingLogin==="archive")showSave("archive");else startEditing();},"loginError");};
function showSave(action="save"){
    operation=action;$("saveTitle").textContent=action==="archive"?"Elimina (archivia) istruzione":"Registra modifica istruzione";
    for(const input of $("saveForm").querySelectorAll("[name]"))input.value=item[input.name] || "";
    syncCorrectionFields();saveBaseline=JSON.stringify(saveFields());$("saveError").textContent="";$("saveDialog").showModal();
}
function syncCorrectionFields(){const correction=admin && operation==="save";for(const name of ["description","reason"]){const field=$("saveForm").querySelector(`[name="${name}"]`);field.required=!correction;field.closest("label").hidden=correction;}$("instructionCorrection").hidden=!correction;$("confirmSave").textContent=correction?"Salva correzione":"Salva e registra nello storico";}
ipc.on("quality-correction-mode",(_e:any,enabled:boolean)=>{admin=enabled;syncCorrectionFields();$("status").textContent=enabled?"Modalità correzione amministrativa: salvataggi senza nuove voci nello storico.":"Modalità ordinaria ripristinata: i salvataggi vengono registrati nello storico.";});
$("save").onclick=()=>showSave();$("saveCancel").onclick=()=>$("saveDialog").close();
$("archive").onclick=()=>void work(async()=>{if(!await authorize("archive"))return;if(dirty()&&!await confirmDiscardChanges("Archiviare l’istruzione scartando il testo non salvato?"))return;showSave("archive");});
$("saveForm").onsubmit=(e:Event)=>{e.preventDefault();void work(async()=>{
    const fields=saveFields();
    await api(operation,{item:{...item,...fields,instructionHtml:editor.getHTML()}});$("saveDialog").close();editing=false;editor.setEditable(false);
    if(operation==="archive"){await api("close");return;}await load();$("status").textContent=admin?"Correzione salvata senza nuova voce nello storico.":"Istruzione salvata nello storico.";
},"saveError");};
$("cancel").onclick=()=>void work(async()=>{if(dirty()&&!await confirmDiscardChanges())return;editing=false;editor.setEditable(false);await load();});
$("print").onclick=()=>void work(async()=>{await api("print");});
$("close").onclick=()=>void api("close");
$("history").onclick=()=>void work(async()=>{const r=await api("history");$("historyBody").innerHTML=r.items.map((entry:any)=>`<article class="history-entry"><h3>Versione ${entry.after.revision} · ${esc(entry.actor)} · ${esc(new Date(entry.at).toLocaleString("it-IT",{timeZone:"Europe/Rome"}))}</h3><p><strong>Cosa:</strong> ${esc(entry.description)}<br><strong>Perché:</strong> ${esc(entry.reason)}</p><p>Edizione ${esc(entry.after.edition)}</p><details><summary>Leggi il testo di questa versione</summary><div class="instruction-paper" data-history-version="${entry.after.revision}"></div></details></article>`).join("");
    for(let index=0;index<r.items.length;index++){const host=$("historyBody").querySelector(`[data-history-version="${r.items[index].after.revision}"]`);const historyEditor=createQualityRichEditor(host,document.createElement("div"),()=>{});historyEditor.commands.setContent(r.items[index].after.instructionHtml || "<p></p>");historicalEditors.push(historyEditor);}
    $("historyDialog").showModal();
});
const historicalEditors:ReturnType<typeof createQualityRichEditor>[]=[];
$("historyClose").onclick=()=>$("historyDialog").close();$("historyDialog").addEventListener("close",()=>{for(const e of historicalEditors)e.destroy();historicalEditors.length=0;});
window.addEventListener("beforeunload",e=>{if(dirty()){e.preventDefault();e.returnValue=false;}});
window.addEventListener("focus",()=>{if(!editing && !busy && item && !$("saveDialog").open && !$("historyDialog").open && !$("loginDialog").open)void work(load);});
void work(load);
