import { BrowserWindow } from "electron";

/** Self-contained so the same recovery can run in every local renderer. */
export function installDialogFocusRecovery(restoreWindowFocus?: () => void) {
    const installed = Symbol.for("aypi.dialog-focus-recovery");
    if (document[installed]) {
        if (restoreWindowFocus)
            document[installed].restoreWindowFocus = restoreWindowFocus;
        return;
    }
    const state = (document[installed] = { restoreWindowFocus });
    let pending = false,
        resetting = false;
    const recoverWindow = () => {
        if (!document.hasFocus()) state.restoreWindowFocus?.();
    };
    const editable = (target: EventTarget | null): target is HTMLElement =>
        target instanceof HTMLElement &&
        (target.isContentEditable ||
            target.matches(
                "textarea:not(:disabled):not([readonly]),input:not(:disabled):not([readonly]):not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]):not([type=hidden])",
            ));
    const recover = (target: EventTarget | null) => {
        if (
            !pending ||
            resetting ||
            !editable(target) ||
            !target.isConnected ||
            target.closest("dialog:not([open]),[inert]")
        )
            return;
        pending = false;
        resetting = true;
        try {
            // DOM focus alone can survive a modal while Chromium's editing context does not.
            target.blur();
            target.focus({ preventScroll: true });
        } finally {
            resetting = false;
        }
    };
    const afterClose = () => {
        pending = true;
        // Let the module's own close listeners finish restoring focus first.
        requestAnimationFrame(() => {
            recoverWindow();
            recover(document.activeElement);
        });
    };
    document.addEventListener(
        "close",
        (event) => {
            if (event.target instanceof HTMLDialogElement) afterClose();
        },
        true,
    );
    // Keep recovery armed when closing restores body/a button. The next editable
    // control may belong to a reopened form, with entirely new input elements.
    document.addEventListener(
        "focusin",
        (event) => {
            // Programmatic focus (including recovery itself and background
            // refreshes) must never activate a native window.
            recover(event.target);
        },
        true,
    );
    document.addEventListener(
        "pointerdown",
        (event) => {
            recoverWindow();
            if (event.target === document.activeElement) recover(event.target);
        },
        true,
    );
    window.addEventListener("blur", () => {
        pending = true;
    });
    window.addEventListener("focus", () => {
        requestAnimationFrame(() => recover(document.activeElement));
    });
    // Chromium's native confirmations can leave BrowserWindow.isFocused() true
    // while document.hasFocus() is false. Recover after the native modal exits.
    const dialogs = window as unknown as Record<
        string,
        (...args: any[]) => any
    >;
    for (const name of ["confirm", "alert"]) {
        const native = dialogs[name].bind(window);
        dialogs[name] = (...args: any[]) => {
            try {
                return native(...args);
            } finally {
                afterClose();
            }
        };
    }
}

/** Install once per document, including reloads, in all AyPi module windows. */
export function installWindowDialogFocusRecovery(win: BrowserWindow) {
    const channel = "aypi-dialog-focus-recovery";
    let lastRecovery = -Infinity;
    win.webContents.on("ipc-message", (_event, requested) => {
        if (
            requested !== channel ||
            win.isDestroyed() ||
            win.webContents.isDestroyed() ||
            !win.isFocused() ||
            BrowserWindow.getFocusedWindow() !== win ||
            Date.now() - lastRecovery < 500 ||
            !win.webContents.getURL().startsWith("file:")
        )
            return;
        // Set the guard before blur/focus: those events can synchronously
        // provoke further renderer requests while Windows activates a peer.
        lastRecovery = Date.now();
        // focus() alone is a no-op on the falsely focused native window.
        win.blur();
        win.focus();
        win.webContents.focus();
    });
    win.webContents.on("dom-ready", () => {
        if (
            win.isDestroyed() ||
            win.webContents.isDestroyed() ||
            !win.webContents.getURL().startsWith("file:")
        )
            return;
        void win.webContents
            .executeJavaScript(
                `(${installDialogFocusRecovery.toString()})(() => { if (typeof require === 'function') require('electron').ipcRenderer.send('${channel}'); })`,
            )
            .catch((error) => {
                if (!win.isDestroyed() && !win.webContents.isDestroyed())
                    console.error(
                        "AyPi: impossibile inizializzare il recupero del focus",
                        error,
                    );
            });
    });
}
