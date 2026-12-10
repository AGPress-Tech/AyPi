import { BrowserWindow, dialog } from "electron";

/** Async native close confirmation keeps the renderer keyboard focus available on cancellation. */
export function installUnsavedWindowClose(win: BrowserWindow, message: string) {
    let pending = false;
    win.webContents.on("will-prevent-unload", () => {
        if (pending || win.isDestroyed()) return;
        pending = true;
        void dialog
            .showMessageBox(win, {
                type: "question",
                title: "Modifiche non salvate",
                buttons: ["Scarta modifiche", "Annulla"],
                defaultId: 1,
                cancelId: 1,
                message,
            })
            .then((result) => {
                if (win.isDestroyed()) return;
                if (result.response === 0) {
                    win.destroy();
                    return;
                }
                win.focus();
                win.webContents.focus();
            })
            .catch(() => {
                if (!win.isDestroyed()) {
                    win.focus();
                    win.webContents.focus();
                }
            })
            .finally(() => {
                pending = false;
            });
    });
}
