import { BrowserWindow, ipcMain, screen, WebContents } from "electron";
import { AnalysisDestinationCache } from "./analysis-destination-cache";
import { AnalysisContextMenu } from "./analysis-context-menu";
import path from "path";
import {
    ANALYSIS_TARGETS,
    AnalysisTarget,
    AnalysisContext,
    validateAnalysisContext,
} from "./analysis-navigation-model";
import { requestAypiBackend } from "./file-manager/backend-client";
import { registerAnalysisUiPreferences } from "./analysis-ui-preferences";
import { canAccessStationEntry } from "./workstations";
import { stationCatalog } from "./workstations-model";
import { registerAnalysisOverview } from "./analysis-overview";

import { registerManagerAnalysis } from "./analysis-manager";

const modules = new Map<
    AnalysisTarget,
    {
        open: () => Promise<BrowserWindow>;
        owns: (event: any) => boolean;
        exists?: (context: AnalysisContext) => Promise<boolean>;
    }
>();
const additionalSources = new Set<(event: any) => boolean>();
const businessWindows = new Map<AnalysisTarget, BrowserWindow>();
const businessTitles = {
    "customer-prices": "Listino clienti",
    "customer-commitments": "Impegni clienti",
    manager: "Manager",
};
const ownsBusiness = (event: any) =>
    [...businessWindows.values()].some(
        (window) =>
            !window.isDestroyed() && event.sender === window.webContents,
    );
const destinationCache = new AnalysisDestinationCache(destinationExists);
const contextMenu = new AnalysisContextMenu();
const preparations = new Map<number, number>();
export function invalidateAnalysisDestinations() {
    destinationCache.clear();
}
/** Native operational modules can offer existing analysis destinations without becoming a destination. */
export function registerAnalysisSource(owns: (event: any) => boolean) {
    additionalSources.add(owns);
}
let main: BrowserWindow | null = null,
    hub: BrowserWindow | null = null,
    overview: BrowserWindow | null = null;
const ready = new Set<number>(),
    pending = new Map<number, AnalysisContext>(),
    observed = new Set<number>();
export function registerAnalysisTarget(
    id: AnalysisTarget,
    open: () => Promise<BrowserWindow>,
    owns: (event: any) => boolean,
    exists?: (context: AnalysisContext) => Promise<boolean>,
) {
    modules.set(id, { open, owns, exists });
    destinationCache.clear();
}
/** Document register links share module factories and station checks, without changing ERP context. */
export function registeredModuleDestinations() {
    return stationCatalog
        .filter(
            (entry) =>
                entry.target &&
                modules.has(entry.target as AnalysisTarget) &&
                !entry.retired,
        )
        .map((entry) => ({
            id: entry.target!,
            label: entry.label,
            available: canAccessStationEntry(entry.id),
        }));
}
export async function openRegisteredModule(target: string) {
    if (!(ANALYSIS_TARGETS as readonly string[]).includes(target))
        throw Error(
            "Modulo interno non registrato. Crearlo e registrarlo in AyPi prima di collegarlo.",
        );
    return navigateAnalysis(target as AnalysisTarget, {});
}
async function destinationExists(
    target: AnalysisTarget,
    context: AnalysisContext,
): Promise<boolean> {
    if (!modules.has(target)) return false;
    const module = modules.get(target)!;
    if (module.exists) return await module.exists(context);
    if (target === "bom-analysis") {
        const result = await requestAypiBackend("/api/erp/bom-analysis", {
            method: "POST",
            body: context.bom
                ? { bom: context.bom }
                : { article: context.article },
        });
        return result.rows?.length > 0;
    }
    if (target === "customer-analysis") {
        const result = await requestAypiBackend("/api/erp/customer-search", {
            method: "POST",
            body: {
                search: context.customerCode || context.customerName,
            },
        });
        const same = (a: string, b?: string) =>
            !!b &&
            a?.trim().toLocaleLowerCase("it") ===
                b.trim().toLocaleLowerCase("it");
        return (
            result.customers?.some((c: any) =>
                context.customerCode
                    ? same(c.code, context.customerCode)
                    : same(c.name, context.customerName),
            ) ?? false
        );
    }
    const result = await requestAypiBackend(`/api/erp/${target}`, {
        method: "POST",
        body: {
            articles: context.article
                ? [{ op: "exact", value: context.article }]
                : [],
            ...(context.documentId
                ? { documentId: Number(context.documentId) }
                : {}),
            ...(!context.documentId && context.documentNo && context.documentKind
                ? {
                    [context.documentKind === "order" ? "orders" : "offers"]: [{ op: "exact", value: context.documentNo }],
                    ...(context.documentKind === "order" ? { delivered: "all", includeCancelled: true } : {}),
                }
                : {}),
            offset: 0,
            limit: 1,
        },
    });
    return result.rows?.length > 0;
}
function observeContextWindow(contents: WebContents) {
    const id = contents.id;
    if (observed.has(id)) return;
    observed.add(id);
    BrowserWindow.fromWebContents(contents)?.on("blur", () => {
        if (contents.isDestroyed()) return;
        preparations.set(id, (preparations.get(id) || 0) + 1);
        contextMenu.cancelBeforePopup(contents);
    });
    contents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
        // Theme updates use history.replaceState in the existing document.
        // Its context listener is still ready; only a new document needs a
        // fresh handshake, otherwise navigation into a reused window is lost.
        if (isInPlace || !isMainFrame) return;
        ready.delete(id);
        preparations.delete(id);
        contextMenu.cancel(contents);
    });
    contents.once("destroyed", () => {
        ready.delete(id);
        pending.delete(id);
        observed.delete(id);
        preparations.delete(id);
        contextMenu.cancel(contents);
    });
}
async function navigateAnalysis(
    target: AnalysisTarget,
    context: AnalysisContext,
) {
    const entry = stationCatalog.find((entry) => entry.target === target);
    if (entry && !canAccessStationEntry(entry.id))
        throw Error("Modulo non accessibile su questa postazione.");
    const module = modules.get(target);
    if (!module) throw Error("Modulo non disponibile.");
    const win = await module.open();
    if (Object.keys(context).length && !win.isDestroyed()) {
        const id = win.webContents.id;
        observeContextWindow(win.webContents);
        if (ready.has(id))
            win.webContents.send("analysis-open-context", context);
        else pending.set(id, context);
    }
    return { ok: true };
}
export async function relatedAnalysisMenuItems(
    source: string,
    payload: unknown,
    sender: WebContents,
    options: { foreground?: boolean; isCurrent?: () => boolean } = {},
): Promise<Electron.MenuItemConstructorOptions[]> {
    const context = validateAnalysisContext(payload),
        items: Electron.MenuItemConstructorOptions[] = [],
        candidates: {
            target: AnalysisTarget;
            label: string;
            context: AnalysisContext;
        }[] = [];
    const add = (
        target: AnalysisTarget,
        label: string,
        value: AnalysisContext,
    ) => {
        const entry = stationCatalog.find((entry) => entry.target === target);
        if (entry && !canAccessStationEntry(entry.id)) return;
        if (target === source) return;
        if (!modules.has(target)) return;
        candidates.push({ target, label, context: value });
    };
    if (
        context.article ||
        context.bom ||
        context.customerCode ||
        context.supplierCode ||
        context.documentId ||
        context.purchaseOrderId ||
        context.productionOrderId ||
        context.contractId
    )
        add(
            "erp-explorer",
            context.purchaseOrderId
                ? "Mostra ordine d’acquisto in Esplora gestionale"
                : "Mostra nel gestionale · Analisi AGPress",
            context,
        );
    if (context.article) {
        add("attrezzaggio", "Mostra schede attrezzaggio dell’articolo", {
            article: context.article,
        });
        add("bar-contracts", "Mostra contratti barra collegati all’articolo", {
            article: context.article,
        });
        add("stock-analysis", "Mostra giacenze dell’articolo", {
            article: context.article,
        });
        add("processing-cycles", "Mostra cicli di lavorazione dell’articolo", {
            article: context.article,
        });
        add("tooling", "Mostra utensili e attrezzature dell’articolo", {
            article: context.article,
        });
        add("article-orders", "Mostra articolo in Analisi venduto", {
            article: context.article,
        });
        add("article-offers", "Mostra articolo in Analisi offerte", {
            article: context.article,
        });
        add("turning-analysis", "Mostra dettagli Analisi Torneria", {
            article: context.article,
        });
        add("bom-analysis", "Mostra distinte che contengono l’articolo", {
            article: context.article,
        });
        add("bom-analysis", "Mostra composizione distinta", {
            bom: context.article,
        });
    }
    if (context.bom) {
        add("attrezzaggio", "Mostra schede attrezzaggio dell’articolo", {
            article: context.bom,
        });
        add("bar-contracts", "Mostra contratti barra collegati all’articolo", {
            article: context.bom,
        });
        add("stock-analysis", "Mostra giacenze dell’articolo", {
            article: context.bom,
        });
        add("processing-cycles", "Mostra cicli di lavorazione dell’articolo", {
            article: context.bom,
        });
        add("tooling", "Mostra utensili e attrezzature dell’articolo", {
            article: context.bom,
        });
        add("bom-analysis", "Mostra composizione distinta", {
            bom: context.bom,
        });
        add("article-orders", "Mostra articolo in Analisi venduto", {
            article: context.bom,
        });
        add("article-offers", "Mostra articolo in Analisi offerte", {
            article: context.bom,
        });
        add("turning-analysis", "Mostra dettagli Analisi Torneria", {
            article: context.bom,
        });
    }
    if (context.customerCode)
        add("stock-analysis", "Mostra giacenze associate al cliente", {
            customerCode: context.customerCode,
        });
    if (context.article || context.customerCode) {
        const exact = context.article
            ? { article: context.article }
            : { customerCode: context.customerCode };
        add("customer-prices", "Mostra listino clienti collegato", exact);
        add("customer-commitments", "Mostra impegni clienti collegati", exact);
    }
    if (context.customerCode)
        add("customer-analysis", "Mostra cliente in Analisi per cliente", {
            customerCode: context.customerCode,
            ...(context.customerName
                ? { customerName: context.customerName }
                : {}),
        });
    else if (context.customerName && context.customerName.length >= 2 && source !== "customer-analysis" && modules.has("customer-analysis")) {
        // Workbook names can be abbreviations (e.g. DMB / DMB srl).
        // Offer ERP identities explicitly; never auto-select a fuzzy match.
        const result = await requestAypiBackend("/api/erp/customer-search", {
            method: "POST",
            body: { search: context.customerName.slice(0, 128) },
        });
        const customers = (result.customers || []).filter((customer: any) => customer.code && customer.name);
        const exact = customers.filter((customer: any) => customer.name.trim().toLocaleLowerCase("it") === context.customerName!.trim().toLocaleLowerCase("it"));
        for (const customer of exact.length ? exact : customers)
            add("customer-analysis", `Mostra cliente in Analisi per cliente · ${customer.name} (${customer.code})`, {
                customerCode: customer.code,
                customerName: customer.name,
            });
    }
    if (context.customerName)
        add(
            "turning-analysis",
            "Mostra produzioni del cliente in Analisi Torneria",
            {
                ...(context.customerCode
                    ? { customerCode: context.customerCode }
                    : {}),
                customerName: context.customerName,
            },
        );
    if ((context.documentId || context.documentNo) && context.documentKind)
        add(
            context.documentKind === "order"
                ? "article-orders"
                : "article-offers",
            context.documentKind === "order"
                ? "Mostra ordine in Analisi venduto"
                : "Mostra offerta in Analisi offerte",
            {
                ...(context.documentId ? { documentId: context.documentId } : {}),
                ...(context.documentNo ? { documentNo: context.documentNo } : {}),
                documentKind: context.documentKind,
            },
        );
    if (context.supplierCode) {
        add("stock-analysis", "Mostra giacenze associate al fornitore", {
            supplierCode: context.supplierCode,
        });
        add(
            "supplier-evaluation",
            "Analizza fornitore in Valutazione fornitori",
            { supplierCode: context.supplierCode },
        );
        add("bar-contracts", "Mostra contratti barra del fornitore", {
            supplierCode: context.supplierCode,
        });
    }
    const available: { item: (typeof candidates)[number]; exists: boolean }[] =
        [];
    // Avoid making valid destinations disappear because all ERP probes start
    // together and exceed the backend's concurrent-search limit.
    for (let index = 0; index < candidates.length; index += 2) {
        if (sender.isDestroyed() || options.isCurrent?.() === false) return [];
        available.push(
            ...(await Promise.all(
                candidates.slice(index, index + 2).map(async (item) => ({
                    item,
                    exists: await destinationCache.probe(
                        item.target,
                        item.context,
                        options.foreground !== false,
                    ),
                })),
            )),
        );
    }
    if (sender.isDestroyed()) return [];
    for (const { item, exists } of available)
        if (exists)
            items.push({
                label: item.label,
                click: () =>
                    void navigateAnalysis(item.target, item.context).catch(
                        (error) => {
                            if (!sender.isDestroyed())
                                sender.send(
                                    "analysis-navigation-error",
                                    (error as Error).message,
                                );
                        },
                    ),
            });
    return items;
}
export function canOpenAnalysis(sender: WebContents) {
    return (
        sender === main?.webContents ||
        sender === hub?.webContents ||
        sender === overview?.webContents ||
        ownsBusiness({ sender }) ||
        [...modules.values()].some((m) => m.owns({ sender })) ||
        [...additionalSources].some((owns) => owns({ sender }))
    );
}
function ownsDocumentSource(event: any) {
    return (
        ((event.sender === overview?.webContents || ownsBusiness(event)) &&
            (canAccessStationEntry("article-orders") ||
                canAccessStationEntry("customer-commitments"))) ||
        [...modules.values()].some((module) => module.owns(event))
    );
}
export function registerAnalysisNavigation(
    mainWindow: BrowserWindow,
    icon: () => string,
) {
    registerAnalysisUiPreferences();
    main = mainWindow;
    registerAnalysisSource(
        (event) =>
            event.sender === overview?.webContents || ownsBusiness(event),
    );
    const clearOverview = registerAnalysisOverview(
        (event) =>
            event.sender === overview?.webContents || ownsBusiness(event),
        (target) => {
            const entry = stationCatalog.find((item) => item.target === target);
            return !!entry && canAccessStationEntry(entry.id);
        },
    );
    registerManagerAnalysis(
        (event) =>
            event.sender === overview?.webContents ||
            event.sender === businessWindows.get("manager")?.webContents,
        () => canAccessStationEntry("manager"),
    );
    ipcMain.on("analysis-context-ready", (event) => {
        if (![...modules.values()].some((m) => m.owns(event))) return;
        const contents = event.sender,
            id = contents.id;
        ready.add(id);
        observeContextWindow(contents);
        const context = pending.get(id);
        if (context) {
            pending.delete(id);
            contents.send("analysis-open-context", context);
        }
    });
    const openHub = async (
        operational: boolean,
        business?: keyof typeof businessTitles,
    ) => {
        const existing = business
            ? businessWindows.get(business)
            : operational
              ? overview
              : hub;
        if (existing && !existing.isDestroyed()) {
            existing.maximize();
            existing.show();
            existing.focus();
            return { ok: true };
        }
        const win = new BrowserWindow({
            width: 1160,
            height: 750,
            minWidth: 920,
            minHeight: 600,
            show: false,
            title: business
                ? `AyPi · ${businessTitles[business]}`
                : operational
                  ? "AyPi · Analisi gestionali"
                  : "AyPi · Analisi AGPress",
            icon: icon(),
            backgroundColor: "#f2f8fc",
            webPreferences: { nodeIntegration: true, contextIsolation: false },
        });
        if (business) businessWindows.set(business, win);
        else if (operational) overview = win;
        else hub = win;
        win.setMenu(null);
        win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        win.webContents.on("will-navigate", (e) => e.preventDefault());
        win.once("ready-to-show", () => {
            if (!win.isDestroyed()) {
                win.maximize();
                win.show();
            }
        });
        win.on("closed", () => {
            if (business && businessWindows.get(business) === win)
                businessWindows.delete(business);
            if (hub === win) hub = null;
            if (overview === win) {
                overview = null;
                clearOverview();
            }
        });
        const theme = /[?&]theme=bluearchive(?:&|$)/.test(
            mainWindow.webContents.getURL(),
        )
            ? "bluearchive"
            : "standard";
        await win.loadFile(
            path.join(__dirname, "..", "pages", "commercial-analysis.html"),
            {
                query: {
                    theme,
                    view: business || (operational ? "operational" : "catalog"),
                },
            },
        );
        return { ok: true };
    };
    ipcMain.handle("commercial-analysis-open", async (event) => {
        if (!canOpenAnalysis(event.sender))
            return { ok: false, error: "Finestra non autorizzata." };
        return openHub(false);
    });
    ipcMain.handle("analysis-overview-open", async () => ({
        ok: false,
        error: "Analisi di supporto temporaneamente disattivate.",
    }));
    ipcMain.on("commercial-analysis-close", (event) => {
        for (const window of businessWindows.values())
            if (event.sender === window.webContents) window.close();
        if (event.sender === hub?.webContents) hub.close();
        if (event.sender === overview?.webContents) overview.close();
    });
    ipcMain.handle("analysis-document-links", async (event, payload) => {
        if (!ownsDocumentSource(event))
            return { ok: false, error: "Finestra non autorizzata." };
        try {
            return {
                ok: true,
                ...(await requestAypiBackend("/api/erp/document-links", {
                    method: "POST",
                    body: payload,
                })),
            };
        } catch (error) {
            return {
                ok: false,
                error: (error as Error).message.includes("(404)")
                    ? "Aggiornare il backend AyPi per i collegamenti tra documenti."
                    : (error as Error).message,
            };
        }
    });
    ipcMain.handle("analysis-document-lines", async (event, payload) => {
        if (!ownsDocumentSource(event))
            return { ok: false, error: "Finestra non autorizzata." };
        try {
            if (
                !payload ||
                !["order", "offer"].includes(payload.kind) ||
                !Number.isInteger(payload.id) ||
                payload.id < 1 ||
                payload.id > 2147483647
            )
                throw Error("Documento non valido.");
            return {
                ok: true,
                ...(await requestAypiBackend("/api/erp/document-lines", {
                    method: "POST",
                    body: { kind: payload.kind, id: payload.id },
                })),
            };
        } catch (error) {
            return { ok: false, error: (error as Error).message };
        }
    });
    ipcMain.handle("analysis-navigate", async (event, payload) => {
        try {
            if (
                !canOpenAnalysis(event.sender) ||
                !ANALYSIS_TARGETS.includes(payload?.target)
            )
                throw Error("Collegamento non autorizzato.");
            return await navigateAnalysis(
                payload.target,
                validateAnalysisContext(payload.context),
            );
        } catch (error) {
            return { ok: false, error: (error as Error).message };
        }
    });
    ipcMain.handle("analysis-context-menu", async (event, payload) => {
        try {
            const source =
                [...modules].find(([, m]) => m.owns(event))?.[0] ||
                ([...additionalSources].some((owns) => owns(event))
                    ? "operational-module"
                    : null);
            if (!source) throw Error("Finestra non autorizzata.");
            const context = validateAnalysisContext(payload);
            observeContextWindow(event.sender);
            preparations.set(
                event.sender.id,
                (preparations.get(event.sender.id) || 0) + 1,
            );
            const position = screen.getCursorScreenPoint();
            await contextMenu.show(event.sender, position, (isCurrent) =>
                relatedAnalysisMenuItems(source, context, event.sender, {
                    isCurrent,
                }),
            );
            return { ok: true };
        } catch (error) {
            return { ok: false, error: (error as Error).message };
        }
    });
    ipcMain.on("analysis-context-menu-prepare", (event, payload) => {
        const source =
            [...modules].find(([, module]) => module.owns(event))?.[0] ||
            ([...additionalSources].some((owns) => owns(event))
                ? "operational-module"
                : null);
        if (!source) return;
        const sender = event.sender;
        observeContextWindow(sender);
        const generation = (preparations.get(sender.id) || 0) + 1;
        preparations.set(sender.id, generation);
        if (!payload) return;
        void relatedAnalysisMenuItems(source, payload, sender, {
            foreground: false,
            isCurrent: () => preparations.get(sender.id) === generation,
        }).catch(() => {});
    });
    ipcMain.on("analysis-context-menu-cancel", (event) => {
        if (!canOpenAnalysis(event.sender)) return;
        preparations.set(
            event.sender.id,
            (preparations.get(event.sender.id) || 0) + 1,
        );
        contextMenu.cancel(event.sender);
    });
}
