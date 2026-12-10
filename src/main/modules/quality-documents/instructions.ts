import { BrowserWindow, ipcMain, shell } from "electron";
import path from "path";
import { requestAypiBackend } from "../file-manager/backend-client";
import { canAccessStationEntry } from "../workstations";
import { setEngineeringWindowTheme } from "../file-manager/themed-window";
import { createAttrezzaggioPreviewPdf } from "../file-manager/attrezzaggio-pdf-preview-ipc";
import { installUnsavedWindowClose } from "../file-manager/unsaved-window-close";

export function registerQualityInstructions(
    main: BrowserWindow,
    icon: () => string,
) {
    const windows = new Map<
        string,
        {
            window: BrowserWindow;
            actor: string;
            employees: string[];
            adminCredential: string;
        }
    >();
    const request = (suffix: string, actor = "", options: any = {}) =>
        requestAypiBackend("/api/quality-documents" + suffix, {
            ...options,
            headers: {
                ...options.headers,
                "x-aypi-actor": encodeURIComponent(actor),
                "x-aypi-user": encodeURIComponent(actor),
                "x-aypi-actor-encoding": "uri",
                "x-aypi-role": "employee",
            },
        });
    async function open(id: string, actor = "", adminCredential = "") {
        const theme = /[?&]theme=bluearchive(?:&|$)/.test(
            main.webContents.getURL(),
        )
            ? "bluearchive"
            : "standard";
        const existing = windows.get(id);
        if (existing && !existing.window.isDestroyed()) {
            if (adminCredential) {
                existing.adminCredential = adminCredential;
                if (actor) existing.actor = actor;
                existing.window.webContents.send(
                    "quality-correction-mode",
                    true,
                );
            }
            setEngineeringWindowTheme(existing.window, theme);
            if (existing.window.isMinimized()) existing.window.restore();
            existing.window.maximize();
            existing.window.show();
            existing.window.focus();
            return existing.window;
        }
        const data = await request("/items/" + encodeURIComponent(id));
        if (data.item?.archived || data.item?.destinationType !== "instruction")
            throw Error("Documento non disponibile come istruzione scritta.");
        const opened = windows.get(id);
        if (opened && !opened.window.isDestroyed()) {
            opened.window.show();
            opened.window.focus();
            return opened.window;
        }
        const win = new BrowserWindow({
            width: 1520,
            height: 960,
            minWidth: 1000,
            minHeight: 680,
            show: false,
            title: `AyPi · ${data.item.code} · ${data.item.title}`,
            icon: icon(),
            webPreferences: { nodeIntegration: true, contextIsolation: false },
        });
        windows.set(id, { window: win, actor, employees: [], adminCredential });
        win.setMenu(null);
        win.once("ready-to-show", () => {
            if (!win.isDestroyed()) {
                win.maximize();
                win.show();
            }
        });
        win.on("closed", () => windows.delete(id));
        win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        win.webContents.on("will-navigate", (e) => e.preventDefault());
        installUnsavedWindowClose(
            win,
            "Chiudere l’istruzione e scartare le modifiche non salvate?",
        );
        await win.loadFile(
            path.join(
                __dirname,
                "..",
                "..",
                "pages",
                "quality-instruction.html",
            ),
            { query: { theme, id } },
        );
        return win;
    }
    ipcMain.handle("quality-open-instruction", async (e, code) => {
        try {
            const url = e.sender.getURL().split("?")[0];
            if (
                !url.startsWith("file:") ||
                !url.endsWith("/processing-cycles.html") ||
                code !== "IL54-7" ||
                !canAccessStationEntry("infoarticoli.openCicli")
            )
                throw Error("Istruzione non autorizzata.");
            const data = await request("/instructions/IL54-7");
            await open(data.item.id);
            return { ok: true };
        } catch (error) {
            return { ok: false, error: (error as Error).message };
        }
    });
    ipcMain.handle("quality-instruction-request", async (e, p) => {
        const entry = [...windows.entries()].find(
            ([, s]) =>
                !s.window.isDestroyed() && s.window.webContents === e.sender,
        );
        if (!entry) return { ok: false, error: "Finestra non autorizzata." };
        const [id, state] = entry;
        try {
            if (p?.action === "footer-settings")
                return { ok: true, ...(await request("/footer-settings")) };
            if (p?.action === "load")
                return {
                    ok: true,
                    ...(await request("/items/" + encodeURIComponent(id))),
                    actor: state.actor,
                    canEdit: canAccessStationEntry("quality-register"),
                    admin: !!state.adminCredential,
                };
            if (p?.action === "close") {
                state.window.close();
                return { ok: true };
            }
            if (p?.action === "history")
                return {
                    ok: true,
                    ...(await request("/history/" + encodeURIComponent(id))),
                };
            if (p?.action === "print") {
                const data = await request("/items/" + encodeURIComponent(id));
                if (!data.printHtml) throw Error("Istruzione non disponibile.");
                if (!data.item.instructionHtml?.replace(/<[^>]*>/g, "").trim())
                    throw Error("L’istruzione è ancora da compilare.");
                const file = await createAttrezzaggioPreviewPdf(
                    {
                        title: data.item.code + " - " + data.item.title,
                        html: data.printHtml,
                        footerTemplate: data.printFooterTemplate,
                        pageSize: "A4",
                        landscape: false,
                    },
                    icon(),
                );
                const error = await shell.openPath(file);
                if (error) throw Error(error);
                return { ok: true };
            }
            if (!canAccessStationEntry("quality-register"))
                throw Error(
                    "Gestione Modulistica non abilitata su questa postazione.",
                );
            if (p?.action === "employees") {
                const data = await requestAypiBackend(
                    "/api/measurement-instruments/employees",
                );
                state.employees = Object.values(
                    data.groups || {},
                ).flat() as string[];
                return { ok: true, groups: data.groups || {} };
            }
            if (p?.action === "login") {
                if (!state.employees.includes(p.name))
                    throw Error("Selezionare un dipendente dall’elenco.");
                state.actor = p.name;
                return { ok: true, actor: state.actor };
            }
            if (!state.actor)
                throw Error(
                    "Selezionare un dipendente per modificare l’istruzione.",
                );
            if (["save", "archive"].includes(p?.action)) {
                if (p.item?.id !== id) throw Error("Documento non valido.");
                const item = {
                    ...p.item,
                    destinationType: "instruction",
                    destinationValue: "",
                };
                const data =
                    p.action === "save" && state.adminCredential
                        ? await request("/corrections", state.actor, {
                              method: "POST",
                              headers: {
                                  "x-aypi-quality-admin-password":
                                      state.adminCredential,
                              },
                              body: { item },
                          })
                        : await request("", state.actor, {
                              method: "POST",
                              body: { action: p.action, item },
                          });
                return { ok: true, ...data };
            }
            throw Error("Operazione non valida.");
        } catch (error) {
            return { ok: false, error: (error as Error).message };
        }
    });
    function revokeCorrections() {
        for (const state of windows.values()) {
            state.adminCredential = "";
            if (!state.window.isDestroyed())
                state.window.webContents.send("quality-correction-mode", false);
        }
    }
    return { open, revokeCorrections };
}
