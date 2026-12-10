import { BrowserWindow, ipcMain, dialog, Menu, shell } from "electron";
import path from "path";
import { requestAypiBackend } from "../file-manager/backend-client";
import { setEngineeringWindowTheme } from "../file-manager/themed-window";
import { canAccessStationEntry } from "../workstations";
import {
    certificationWorkbook,
    certificationFolder,
    inspectQualityWorkbook,
} from "./import";
import { registerLoginPreferencesIpc } from "../login-preferences";
import {
    registeredModuleDestinations,
    openRegisteredModule,
} from "../analysis-navigation";
import { registerQualityInstructions } from "./instructions";
import fs from "fs";
import { installUnsavedWindowClose } from "../file-manager/unsaved-window-close";
export function registerQualityDocumentsIpc(
    main: BrowserWindow,
    icon: () => string,
    openMeasurement: () => unknown,
) {
    registerLoginPreferencesIpc();
    const instructions = registerQualityInstructions(main, icon);
    let window: BrowserWindow | null = null,
        actor = "",
        adminCredential = "",
        employees: string[] = [],
        pending: any[] = [];
    const owns = (e: any) =>
        window && !window.isDestroyed() && e.sender === window.webContents;
    const result = async (fn: () => Promise<any>) => {
        try {
            return { ok: true, ...(await fn()) };
        } catch (error) {
            return { ok: false, error: (error as Error).message };
        }
    };
    const request = (suffix = "", options: any = {}) =>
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
    async function open() {
        const theme = /[?&]theme=bluearchive(?:&|$)/.test(
            main.webContents.getURL(),
        )
            ? "bluearchive"
            : "standard";
        if (window && !window.isDestroyed()) {
            setEngineeringWindowTheme(window, theme);
            if (window.isMinimized()) window.restore();
            window.maximize();
            window.show();
            window.focus();
            return window;
        }
        actor = "";
        adminCredential = "";
        pending = [];
        const win = new BrowserWindow({
            width: 1520,
            height: 960,
            minWidth: 1000,
            minHeight: 680,
            show: false,
            title: "AyPi · Gestione Modulistica",
            icon: icon(),
            webPreferences: { nodeIntegration: true, contextIsolation: false },
        });
        window = win;
        win.setMenu(null);
        win.once("ready-to-show", () => {
            if (!win.isDestroyed()) {
                win.maximize();
                win.show();
            }
        });
        win.on("closed", () => {
            window = null;
            actor = "";
            adminCredential = "";
            instructions.revokeCorrections();
            pending = [];
        });
        win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        win.webContents.on("will-navigate", (e) => e.preventDefault());
        installUnsavedWindowClose(
            win,
            "Chiudere e scartare le modifiche non salvate?",
        );
        await win.loadFile(
            path.join(__dirname, "..", "..", "pages", "quality-documents.html"),
            { query: { theme } },
        );
        return win;
    }
    ipcMain.on("quality-open", (e) => {
        if (e.sender === main.webContents) void open();
    });
    ipcMain.on("quality-register", (e) => {
        if (e.sender === main.webContents) void open();
    });
    ipcMain.on("quality-close", (e) => {
        if (owns(e)) window?.close();
    });
    ipcMain.on("quality-home", (e) => {
        if (owns(e)) {
            main.webContents.send("home-open-page", "qualita");
            if (main.isMinimized()) main.restore();
            main.show();
            main.focus();
        }
    });
    ipcMain.handle("quality-request", async (e, p) =>
        !owns(e)
            ? { ok: false, error: "Finestra non autorizzata." }
            : result(async () => {
                  if (p?.action === "measurement") {
                      if (!canAccessStationEntry("moduli.openTarature"))
                          throw Error(
                              "Modulo non abilitato per questa postazione.",
                          );
                      await openMeasurement();
                      return {};
                  }
                  if (!canAccessStationEntry("quality-register"))
                      throw Error(
                          "Gestione Modulistica non abilitata per questa postazione.",
                      );
                  if (p?.action === "employees") {
                      const data = await requestAypiBackend(
                          "/api/measurement-instruments/employees",
                      );
                      employees = Object.values(
                          data.groups || {},
                      ).flat() as string[];
                      return { groups: data.groups || {} };
                  }
                  if (p?.action === "login") {
                      const name = employees.find((name) => name === p.name);
                      if (!name)
                          throw Error("Selezionare un operatore dall’elenco.");
                      actor = name;
                      return {
                          actor,
                          ...(await request()),
                          modules: registeredModuleDestinations(),
                      };
                  }
                  if (!actor) throw Error("Selezionare un operatore.");
                  if (p?.action === "footer-settings")
                      return request("/footer-settings");
                  if (p?.action === "save-footer-settings") {
                      const data = await request("/footer-settings", {
                          method: "POST",
                          body: { settings: p.settings },
                      });
                      for (const win of BrowserWindow.getAllWindows())
                          if (!win.isDestroyed())
                              win.webContents.send("quality-footer-changed");
                      return data;
                  }
                  if (p?.action === "admin-login") {
                      if (typeof p.password !== "string" || !p.password)
                          throw Error("Inserire la password amministratore.");
                      try {
                          await request("/admin-auth", {
                              method: "POST",
                              headers: {
                                  "x-aypi-quality-admin-password": p.password,
                              },
                          });
                      } catch (error) {
                          const message = (error as Error).message;
                          if (message.includes("(401)"))
                              throw Error(
                                  "Password amministratore non valida.",
                              );
                          if (message.includes("(404)"))
                              throw Error(
                                  "Aggiornare il backend AyPi per abilitare le correzioni amministrative.",
                              );
                          throw error;
                      }
                      adminCredential = p.password;
                      return { admin: true };
                  }
                  if (p?.action === "admin-exit") {
                      adminCredential = "";
                      instructions.revokeCorrections();
                      return { admin: false };
                  }
                  if (p?.action === "list")
                      return {
                          ...(await request()),
                          modules: registeredModuleDestinations(),
                      };
                  if (p?.action === "history")
                      return request("/history/" + encodeURIComponent(p.id));
                  if (["save", "archive", "restore"].includes(p?.action)) {
                      if (
                          p.item?.destinationType === "module" &&
                          !registeredModuleDestinations().some(
                              (m) => m.id === p.item.destinationValue,
                          )
                      )
                          throw Error(
                              "Selezionare un modulo interno registrato in AyPi.",
                          );
                      if (p.action === "save" && p.item?.id && adminCredential)
                          return request("/corrections", {
                              method: "POST",
                              headers: {
                                  "x-aypi-quality-admin-password":
                                      adminCredential,
                              },
                              body: { item: p.item },
                          });
                      return request("", {
                          method: "POST",
                          body: { action: p.action, item: p.item },
                      });
                  }
                  if (p?.action === "browse-path") {
                      const result = await dialog.showOpenDialog(window!, {
                          title: p.folder
                              ? "Collega cartella di rete"
                              : "Collega documento di rete",
                          properties: [p.folder ? "openDirectory" : "openFile"],
                          defaultPath: certificationFolder,
                      });
                      return {
                          canceled: result.canceled,
                          path: result.filePaths?.[0] || "",
                      };
                  }
                  if (p?.action === "open") {
                      const data = await request(
                              "/items/" + encodeURIComponent(p.id),
                          ),
                          item = data.item;
                      if (item.archived) throw Error("Documento archiviato.");
                      if (item.destinationType === "module")
                          return openRegisteredModule(item.destinationValue);
                      if (item.destinationType === "instruction") {
                          await instructions.open(
                              item.id,
                              actor,
                              adminCredential,
                          );
                          return {};
                      }
                      if (item.destinationType === "network") {
                          if (
                              !/^\\\\[^\\/\s]+\\[^\\/]+/.test(
                                  item.destinationValue,
                              ) ||
                              /[\x00-\x1f<>"|?*]/.test(item.destinationValue)
                          )
                              throw Error("Percorso di rete non valido.");
                          await fs.promises.stat(item.destinationValue);
                          const error = await shell.openPath(
                              item.destinationValue,
                          );
                          if (error) throw Error(error);
                          return {};
                      }
                      throw Error(
                          "Nessun collegamento configurato per questo documento.",
                      );
                  }
                  if (p?.action === "preview-import") {
                      let file = certificationWorkbook;
                      if (p.browse) {
                          const chosen = await dialog.showOpenDialog(window!, {
                              title: "Elenco documentale certificazione",
                              defaultPath: certificationFolder,
                              filters: [
                                  {
                                      name: "Excel",
                                      extensions: ["xls", "xlsx"],
                                  },
                              ],
                              properties: ["openFile"],
                          });
                          if (chosen.canceled) return { canceled: true };
                          file = chosen.filePaths[0];
                      }
                      const report = inspectQualityWorkbook(file);
                      pending = report.items;
                      return { ...report, source: file };
                  }
                  if (p?.action === "import") {
                      if (!pending.length)
                          throw Error(
                              "Preparare l’anteprima dell’importazione.",
                          );
                      const data = await request("/import", {
                          method: "POST",
                          body: { items: pending, reason: p.reason },
                      });
                      pending = [];
                      return data;
                  }
                  if (p?.action === "source") {
                      const error = await shell.openPath(certificationFolder);
                      if (error) throw Error(error);
                      return {};
                  }
                  if (p?.action === "context") {
                      const id = p.id;
                      Menu.buildFromTemplate([
                          {
                              label: "Apri documento / modulo",
                              enabled: !p.archived,
                              click: () =>
                                  window?.webContents.send("quality-command", {
                                      action: "open",
                                      id,
                                  }),
                          },
                          {
                              label: "Modifica",
                              enabled: !p.archived,
                              click: () =>
                                  window?.webContents.send("quality-command", {
                                      action: "edit",
                                      id,
                                  }),
                          },
                          {
                              label: "Storico revisioni",
                              click: () =>
                                  window?.webContents.send("quality-command", {
                                      action: "history",
                                      id,
                                  }),
                          },
                          {
                              label: p.archived
                                  ? "Ripristina"
                                  : "Elimina (archivia)",
                              click: () =>
                                  window?.webContents.send("quality-command", {
                                      action: p.archived
                                          ? "restore"
                                          : "archive",
                                      id,
                                  }),
                          },
                      ]).popup({ window: window! });
                      return {};
                  }
                  throw Error("Operazione non valida.");
              }),
    );
    // Shared footer lookup is read-only and available to local AyPi documents.
    ipcMain.handle("quality-document-footer", async (e, code) =>
        result(async () => {
            const file = e.sender.getURL().split("?")[0];
            if (
                !file.startsWith("file:") ||
                !file.endsWith("/processing-cycles.html") ||
                code !== "M08-7"
            )
                throw Error("Documento non autorizzato.");
            return request("/footer/" + encodeURIComponent(code));
        }),
    );
    return { open };
}
