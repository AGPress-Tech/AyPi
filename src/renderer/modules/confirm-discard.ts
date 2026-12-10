/** Same in-page confirmation as Processing Cycles, without blocking Electron's native input focus. */
let pending: Promise<boolean> | null = null;
export function confirmDiscardChanges(
    message = "Scartare le modifiche non salvate?",
): Promise<boolean> {
    if (pending) return pending;
    let dialog = document.getElementById(
        "discardChangesDialog",
    ) as HTMLDialogElement | null;
    if (!dialog) {
        dialog = document.createElement("dialog");
        dialog.id = "discardChangesDialog";
        dialog.className = "aypi-discard-dialog";
        dialog.setAttribute("aria-labelledby", "discardChangesTitle");
        dialog.setAttribute("aria-describedby", "discardChangesMessage");
        dialog.innerHTML =
            '<form method="dialog"><div class="dialog-heading"><h2 id="discardChangesTitle">Modifiche non salvate</h2><p id="discardChangesMessage"></p></div><div class="dialog-actions"><button value="cancel" autofocus>Annulla</button><button value="discard" class="primary">Scarta modifiche</button></div></form>';
        document.body.append(dialog);
    }
    const active =
        document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
    dialog.querySelector("#discardChangesMessage")!.textContent = message;
    dialog.returnValue = "cancel";
    pending = new Promise((resolve) =>
        dialog!.addEventListener(
            "close",
            () => {
                const discarded = dialog!.returnValue === "discard";
                pending = null;
                if (active?.isConnected) active.focus({ preventScroll: true });
                resolve(discarded);
            },
            { once: true },
        ),
    );
    dialog.showModal();
    return pending;
}
