import { defaultQualityPageLayout,normalizeQualityPageLayout } from "../../../backend/src/modules/quality-documents/page-layout-model";
import { createQualityRichEditor } from "../modules/quality-rich-editor";
import { createQualityPagedView } from "../modules/quality-paged-view";
import { installRememberedLogins,rememberSuccessfulLogin } from "../modules/remembered-login";
import { confirmDiscardChanges } from "../modules/confirm-discard";
import { installDialogFocusRecovery } from "../modules/dialog-focus-recovery";
import { installCertifiedFooterStyles,defaultFooterSettings,type FooterSettings } from "../modules/quality-document-footer";
const ipc=require("electron").ipcRenderer;
const $=(id:string)=>document.getElementById(id) as any;
document.addEventListener("quality-editor-status",((event:CustomEvent)=>{
    $("documentWordCount").textContent=`${event.detail.words} parole`;$("documentCharCount").textContent=`${event.detail.characters} caratteri`;
}) as EventListener);
let aids={ruler:true,rulerVertical:true,guides:false};
try{const saved=JSON.parse(localStorage.getItem('aypi.quality.editor-aids')||'{}');for(const key of Object.keys(aids))if(typeof saved[key]==='boolean')aids[key]=saved[key];}catch{}
function applyEditingAids(){document.body.dataset.editing=String(editing);document.body.dataset.pageGuides=String(aids.guides);document.body.dataset.verticalRuler=String(editing&&aids.rulerVertical);$("documentRuler").hidden=!editing||!aids.ruler;}
function setDocumentView(zoom:number,ruler?:boolean){
    document.querySelector<HTMLElement>(".instruction-scroll>.instruction-paper")!.style.zoom=String(zoom/100);
    $("documentRuler").style.zoom=String(zoom/100);if(ruler!==undefined)aids.ruler=ruler;applyEditingAids();
    $("documentZoom").value=String(zoom);$("documentZoomLabel").textContent=`${zoom}%`;
}
document.addEventListener("quality-editor-view",((event:CustomEvent)=>{for(const key of Object.keys(aids))if(typeof event.detail[key]==='boolean')aids[key]=event.detail[key];localStorage.setItem('aypi.quality.editor-aids',JSON.stringify(aids));setDocumentView(event.detail.zoom);}) as EventListener);
document.addEventListener("quality-page-count",((event:CustomEvent)=>$("documentPageCount").textContent=event.detail.pages===1?"1 pagina A4":`${event.detail.pages} pagine A4`) as EventListener);
$("documentZoom").oninput=()=>setDocumentView(Number($("documentZoom").value));
const esc=(value:unknown)=>String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]!);
let item:any=null,actor="",canEdit=false,admin=false,editing=false,busy=false,baseline="",operation="save",saveBaseline="",pendingLogin="edit",groups:Record<string,string[]>={};
const editor=createQualityRichEditor($("richDocument"),$("richToolbar"),()=>sync());
for(const [key,selector]of [["ruler","[data-ruler]"],["rulerVertical","[data-ruler-vertical]"],["guides","[data-guides]"]])document.querySelector<HTMLInputElement>(selector)!.checked=aids[key];
const documentSnapshot=()=>JSON.stringify({html:editor.getHTML(),pageLayout:editor.state.doc.attrs.pageLayout});
const pagedView=createQualityPagedView(editor,document.querySelector<HTMLElement>(".quality-paged-document")!);
installRememberedLogins();
installDialogFocusRecovery();
installCertifiedFooterStyles();
let footerSettings:FooterSettings=defaultFooterSettings;
function renderFooter(){if(item)pagedView.update($("saveDialog").open?{...item,...saveFields()}:item,footerSettings);}
const api=async(action:string,p:any={})=>{const r=await ipc.invoke("quality-instruction-request",{action,...p});if(!r.ok)throw Error(r.error || "Operazione non riuscita.");return r;};
const saveFields=()=>Object.fromEntries(Array.from($("saveForm").querySelectorAll("[name]")).map((input:any)=>[input.name,input.value]));
const dirty=()=> (editing && documentSnapshot()!==baseline) || ($("saveDialog").open && JSON.stringify(saveFields())!==saveBaseline);
async function work(fn:()=>Promise<void>,error="status"){if(busy)return;busy=true;sync();try{$(error).textContent="";await fn();}catch(e){$(error).textContent=(e as Error).message;}finally{busy=false;sync();}}
function sync(){
    applyEditingAids();
    $("edit").hidden=editing || !canEdit;$("archive").hidden=!canEdit;$("save").hidden=$("cancel").hidden=!editing;$("richToolbar").hidden=!editing;
    for(const id of ["edit","save","archive","history","print","confirmSave"])$(id).disabled=busy || !item;
    $("print").disabled=busy || !item || editing || editor.isEmpty;
    $("emptyState").hidden=editing || !editor.isEmpty;
}
async function load(){const r=await api("load");item=r.item;footerSettings=r.footerSettings || defaultFooterSettings;renderFooter();actor=r.actor;canEdit=r.canEdit;admin=!!r.admin;editor.commands.setContent(item.instructionHtml || "<p></p>");editor.view.dispatch(editor.state.tr.setDocAttribute("pageLayout",normalizeQualityPageLayout(item.pageLayout)).setMeta("addToHistory",false));baseline=documentSnapshot();$("instructionTitle").textContent=`${item.code} · ${item.title}`;$("metadata").textContent=`Edizione ${item.edition || "da definire"} · Versione ${item.revision}${item.date?" · "+item.date.split("-").reverse().join("/"):""}${actor?" · "+actor:""}${admin?" · Admin: correzioni senza storico":""}`;sync();}
function startEditing(){editing=true;editor.setEditable(true);baseline=documentSnapshot();sync();editor.commands.focus("end");}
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
$("saveForm").addEventListener("input",renderFooter);$("saveDialog").addEventListener("close",renderFooter);
$("save").onclick=()=>showSave();$("saveCancel").onclick=()=>$("saveDialog").close();
$("archive").onclick=()=>void work(async()=>{if(!await authorize("archive"))return;if(dirty()&&!await confirmDiscardChanges("Archiviare l’istruzione scartando il testo non salvato?"))return;showSave("archive");});
$("saveForm").onsubmit=(e:Event)=>{e.preventDefault();void work(async()=>{
    const fields=saveFields();
    await api(operation,{item:{...item,...fields,instructionHtml:editor.getHTML(),pageLayout:editor.state.doc.attrs.pageLayout}});$("saveDialog").close();editing=false;editor.setEditable(false);
    if(operation==="archive"){await api("close");return;}await load();$("status").textContent=admin?"Correzione salvata senza nuova voce nello storico.":"Istruzione salvata nello storico.";
},"saveError");};
$("cancel").onclick=()=>void work(async()=>{if(dirty()&&!await confirmDiscardChanges())return;editing=false;editor.setEditable(false);await load();});
$("print").onclick=()=>void work(async()=>{await api("print");});
$("close").onclick=()=>void api("close");
$("history").onclick=()=>void work(async()=>{const r=await api("history");$("historyBody").innerHTML=r.items.map((entry:any)=>`<article class="history-entry"><h3>Versione ${entry.after.revision} · ${esc(entry.actor)} · ${esc(new Date(entry.at).toLocaleString("it-IT",{timeZone:"Europe/Rome"}))}</h3><p><strong>Cosa:</strong> ${esc(entry.description)}<br><strong>Perché:</strong> ${esc(entry.reason)}</p><p>Edizione ${esc(entry.after.edition)}</p><details><summary>Leggi il testo di questa versione</summary><div class="instruction-paper" data-history-version="${entry.after.revision}"></div></details></article>`).join("");
    for(let index=0;index<r.items.length;index++){const host=$("historyBody").querySelector(`[data-history-version="${r.items[index].after.revision}"]`);const historyEditor=createQualityRichEditor(host,document.createElement("div"),()=>{});historyEditor.commands.setContent(r.items[index].after.instructionHtml || "<p></p>");historicalEditors.push(historyEditor);}
    $("historyDialog").showModal();
});
ipc.on("quality-footer-changed",()=>{void api("footer-settings").then(r=>{footerSettings=r.settings;renderFooter();}).catch(error=>$("status").textContent=error.message);});
const historicalEditors:ReturnType<typeof createQualityRichEditor>[]=[];
$("historyClose").onclick=()=>$("historyDialog").close();$("historyDialog").addEventListener("close",()=>{for(const e of historicalEditors)e.destroy();historicalEditors.length=0;});
window.addEventListener("beforeunload",e=>{if(dirty()){e.preventDefault();e.returnValue=false;}});
document.addEventListener("keydown",e=>{
    if(!(e.ctrlKey||e.metaKey)||e.altKey||document.querySelector("dialog[open]"))return;
    if(e.key.toLowerCase()==="s"&&editing){e.preventDefault();$("save").click();}
    if(e.key.toLowerCase()==="f"&&editing){e.preventDefault();const find=document.querySelector<HTMLElement>(".editor-find")!;find.hidden=false;find.querySelector<HTMLInputElement>("[data-find]")!.focus();}
});
window.addEventListener("focus",()=>{if(!editing && !busy && item && !$("saveDialog").open && !$("historyDialog").open && !$("loginDialog").open)void work(load);});
void work(load);
