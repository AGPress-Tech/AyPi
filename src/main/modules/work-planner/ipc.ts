import { app, BrowserWindow, dialog, ipcMain } from "electron";
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { requestAypiBackend } from "../file-manager/backend-client";
import { installUnsavedWindowClose } from "../file-manager/unsaved-window-close";
import { canAccessStationEntry } from "../workstations";
import { parseWorkPlan, WORK_PLAN_SOURCE } from "./import";
import { readAypiCommits } from "./git";

export function registerWorkPlannerIpc(main: BrowserWindow, options: {
    icon: () => string;
    request?: typeof requestAypiBackend; stationAllowed?: () => boolean; source?: string; repository?: string | false;
}) {
    let win: BrowserWindow | null = null;
    let pendingImport: { token: string; data: ReturnType<typeof parseWorkPlan>; expires: number } | null = null;
    const request = options.request || requestAypiBackend;
    const allowed = () => {
        try { return !main.isDestroyed() && new URL(main.webContents.getURL()).searchParams.get("theme") === "bluearchive" && (options.stationAllowed || (() => canAccessStationEntry("work-planner-open")))(); }
        catch { return false; }
    };
    // Hide on home/theme navigation, retaining any unsaved draft.
    // Every IPC is still denied until the home session is authorized again.
    const revoke = () => { pendingImport = null; if(win&&!win.isDestroyed())win.hide(); };
    main.webContents.on("did-start-navigation", (_e, _url, inPlace, isMainFrame) => { if (!inPlace && isMainFrame) revoke(); });
    main.once("closed", () => { pendingImport=null; if(win&&!win.isDestroyed())win.destroy(); win=null; });
    const backend = async (endpoint: string, method = "GET", body?: any) => {
        if (!allowed()) throw Error("Accesso Blue Archive non disponibile.");
        return request("/api/work-planner" + endpoint, { method, ...(body === undefined ? {} : {body}), headers: { "x-aypi-theme": "bluearchive" } });
    };
    ipcMain.handle("assistant-context-menu", async event => {
        if (event.sender !== main.webContents || main.isDestroyed() || new URL(main.webContents.getURL()).searchParams.get("theme") !== "bluearchive") return {ok:false,error:"Interazione disponibile solo nell'assistente Blue Archive."};
        return {ok:true,workPlannerEnabled:allowed()};
    });
    ipcMain.handle("work-planner-open", async event => {
        try {
            if (event.sender !== main.webContents || !allowed()) throw Error("Programma di lavoro disponibile solo in Blue Archive e nelle postazioni abilitate.");
            if (win && !win.isDestroyed()) { if(win.isMinimized()) win.restore(); win.show(); win.focus(); return {ok:true}; }
            const next = new BrowserWindow({ width:1480, height:940, minWidth:1000, minHeight:680, show:false, title:"AyPi · Programma di lavoro", icon:options.icon(), backgroundColor:"#edf8ff", webPreferences:{nodeIntegration:true,contextIsolation:false} });
            win = next; next.setMenu(null); next.maximize();
            installUnsavedWindowClose(next, "Ci sono modifiche al progetto o una nota non ancora salvate. Scartarle?");
            next.webContents.setWindowOpenHandler(() => ({action:"deny"}));
            next.webContents.on("will-navigate", e => e.preventDefault());
            next.once("ready-to-show", () => { if (allowed() && !next.isDestroyed()) next.show(); else revoke(); });
            next.on("closed", () => { if(win === next) { win=null; pendingImport=null; } });
            await next.loadFile(path.join(__dirname,"..","..","pages","work-planner.html"), {query:{theme:"bluearchive"}});
            return {ok:true};
        } catch(e) { return {ok:false,error:(e as Error).message}; }
    });
    const handle = (channel: string, action: (payload: any) => any) => ipcMain.handle(channel, async (event, payload) => {
        try {
            if (!allowed() || !win || event.sender !== win.webContents) throw Error("Finestra non autorizzata o accesso Blue Archive terminato.");
            const owner = win, result = await action(payload);
            if (!allowed() || win !== owner || owner.isDestroyed()) throw Error("Sessione terminata.");
            return {ok:true,...result};
        } catch(e) { return {ok:false,error:(e as Error).message}; }
    });
    handle("work-planner-load", async () => {
        const repository=options.repository===false?null:options.repository||path.join(app.getPath("documents"),"AyPi");
        let syncWarning="";
        if(repository&&fs.existsSync(path.join(repository,".git"))){
            try{await backend("/git","POST",{commits:await readAypiCommits(repository)});}
            catch(e){syncWarning="Aggiornamento storico Git non riuscito: "+(e as Error).message;}
        }
        return {...await backend(""),syncWarning};
    });
    handle("work-planner-history", p => {
        if(typeof p !== "string" || !/^[\w-]{1,100}$/.test(p)) throw Error("Progetto non valido.");
        return backend("/projects/"+encodeURIComponent(p)+"/history");
    });
    handle("work-planner-save", p => backend("/projects", "POST", p));
    handle("work-planner-preferences-load",()=>backend("/preferences"));
    handle("work-planner-preferences-save",p=>backend("/preferences","PUT",p));
    handle("work-planner-import-preview", async payload => {
        let source = options.source || WORK_PLAN_SOURCE;
        if(payload?.choose) {
            const picked = await dialog.showOpenDialog(win!, {title:"Importa programma di lavoro",defaultPath:source,properties:["openFile"],filters:[{name:"Excel",extensions:["xlsx"]}]});
            if(picked.canceled || !picked.filePaths[0]) return {canceled:true};
            source=picked.filePaths[0];
        }
        const stat = await fs.promises.stat(source);
        if (!stat.isFile() || stat.size > 10*1024*1024) throw Error("File non valido o superiore a 10 MiB.");
        const data = parseWorkPlan(await fs.promises.readFile(source), source), token=randomUUID();
        pendingImport={token,data,expires:Date.now()+10*60*1000};
        return {preview:{...data,token}};
    });
    handle("work-planner-import-commit", async payload => {
        if(!pendingImport || payload?.token !== pendingImport.token || pendingImport.expires < Date.now()) throw Error("Anteprima scaduta: rileggere il file prima di importare.");
        const result = await backend("/import","POST",pendingImport.data);
        pendingImport=null; return {import:result};
    });
    return { revoke };
}
