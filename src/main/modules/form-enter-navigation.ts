import type { BrowserWindow, WebFrameMain } from "electron";

/** Self-contained so native forms, legacy sheets and embedded modules share the rule. */
export function installFormEnterNavigation() {
    const installed = Symbol.for("aypi.form-enter-navigation");
    if (document[installed]) return;
    document[installed] = true;
    const submitting = new WeakSet<HTMLElement>();
    let implicitEnterForm: HTMLFormElement | null = null, approvedSubmit: HTMLElement | null = null;
    type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLElement;
    const widgetSelector = '[role="combobox"],.fp-custom-select__button,.pm-custom-select__button,[data-aypi-enter-field]';
    const isControl = (node: Element): node is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
        node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement;
    const visible = (node: HTMLElement) => {
        if (!node.isConnected || node.closest("[hidden],[inert],[aria-hidden=true],dialog:not([open])")) return false;
        const style = getComputedStyle(node);
        return Array.from(node.getClientRects()).some(rect => rect.width > 0 && rect.height > 0) && style.opacity !== "0" && style.visibility !== "hidden" && style.visibility !== "collapse";
    };
    const enabled = (node: HTMLElement) => visible(node) && !node.matches(":disabled,[aria-disabled=true]");
    const constraint = (node: HTMLElement) => {
        if (isControl(node)) return node;
        const select = node.closest(".fp-custom-select,.pm-custom-select")?.previousElementSibling;
        return select instanceof HTMLSelectElement ? select : null;
    };
    const order = (a: HTMLElement, b: HTMLElement) => {
        const at = a.tabIndex > 0 ? a.tabIndex : Infinity, bt = b.tabIndex > 0 ? b.tabIndex : Infinity;
        return at - bt || (a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    };
    const fields = (scope: HTMLElement): Field[] => {
        const nodes = scope instanceof HTMLFormElement
            ? [...Array.from(scope.elements), ...Array.from(scope.querySelectorAll<HTMLElement>(widgetSelector))]
            : Array.from(scope.querySelectorAll<HTMLElement>('input,select,textarea,' + widgetSelector));
        const candidates = [...new Set(nodes)].filter((node): node is Field => {
            if (!(node instanceof HTMLElement) || !enabled(node) || node.tabIndex < 0) return false;
            if (node instanceof HTMLInputElement && ["hidden", "button", "submit", "reset", "image"].includes(node.type)) return false;
            if ((node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) && node.readOnly) return false;
            return isControl(node) || node.matches(widgetSelector);
        });
        // A radio group has the same single Tab stop as the native browser.
        const stops = candidates.filter(node => {
            if (!(node instanceof HTMLInputElement) || node.type !== "radio" || !node.name) return true;
            const group = candidates.filter((other): other is HTMLInputElement => other instanceof HTMLInputElement && other.type === "radio" && other.name === node.name && other.form === node.form);
            return node === (group.find(other => other.checked) || group[0]);
        });
        return stops.sort(order);
    };
    const scopeFor = (target: HTMLElement): HTMLElement | null => {
        const form = isControl(target) ? target.form : target.closest("form");
        const modal = target.closest<HTMLElement>('dialog,[role="dialog"]');
        const explicit = target.closest<HTMLElement>("[data-aypi-form]");
        if (form && (!modal || modal.contains(form))) return form;
        if (explicit && (!modal || modal.contains(explicit))) return explicit;
        return modal;
    };
    const submitter = (scope: HTMLElement) => {
        const explicit = scope.dataset.aypiForm;
        if (explicit) {
            const button = document.getElementById(explicit);
            return button instanceof HTMLButtonElement || button instanceof HTMLInputElement ? button : null;
        }
        const nodes = scope instanceof HTMLFormElement ? Array.from(scope.elements) : Array.from(scope.querySelectorAll("button,input[type=submit]"));
        const buttons = nodes.filter((node): node is HTMLButtonElement | HTMLInputElement => {
            if (!(node instanceof HTMLButtonElement || node instanceof HTMLInputElement)) return false;
            if (!enabled(node)) return false;
            const label = (node.textContent || "") + " " + node.value + " " + (node.getAttribute("aria-label") || "");
            if (/^\s*(annulla|elimina|scarta|chiudi|rimuovi|cancel|delete|close)\b/i.test(label)) return false;
            if (/cancel|close|delete|remove|discard|retry|recover/i.test(node.id) && !/^\s*(salva|save)\b/i.test(label)) return false;
            if (node.getAttribute("role") === "tab" || node.closest('[role="tablist"]')) return false;
            if (node.type === "reset" || node instanceof HTMLInputElement && node.type !== "submit") return false;
            if (scope instanceof HTMLFormElement && node.form !== scope) return false;
            // Legacy dialogs have click handlers instead of a form submit.
            return node.type === "submit" || /save|submit|confirm|accept|login/i.test(node.id) || /^\s*(salva|conferma|applica|accedi|entra|attiva|aggiungi|continua|prosegui|invia|aggiorna|sblocca|save|ok|submit)\b/i.test(label);
        });
        const native = buttons.filter(button => button.type === "submit");
        if (scope instanceof HTMLFormElement && native.length) return native.length === 1 ? native[0] : null;
        // Login selectors/reload actions can contain "login" in their IDs.
        // Prefer the actual confirmation label, including click-based forms.
        const confirmations = buttons.filter(button => /^\s*(salva|conferma|applica|accedi|entra|attiva|aggiungi|continua|prosegui|invia|aggiorna|sblocca|save|ok|submit)\b/i.test(button.textContent || button.value || button.getAttribute("aria-label") || ""));
        return confirmations.length === 1 ? confirmations[0] : buttons.length === 1 ? buttons[0] : null;
    };
    const validate = (scope: HTMLElement) => {
        const valid = scope instanceof HTMLFormElement ? scope.checkValidity() : fields(scope).every(field => constraint(field)?.checkValidity() !== false);
        if (valid) return true;
        const first = fields(scope).find(field => constraint(field)?.validity.valid === false);
        if (first) {
            first.focus();
            const control = constraint(first)!;
            if (visible(control)) control.reportValidity();
            else if (!first.closest(".fp-custom-select.is-open,.pm-custom-select.is-open")) first.click();
        } else fields(scope)[0]?.focus();
        return false;
    };
    // Native autocomplete/select acceptance can still cause an implicit
    // submit on keypress. Only our validated last-field action may submit
    // while Enter originates from a data field.
    window.addEventListener("submit", event => {
        if (event.target === implicitEnterForm && approvedSubmit !== implicitEnterForm) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);
    window.addEventListener("keyup", () => { implicitEnterForm = null; }, true);
    window.addEventListener("pointerdown", () => { implicitEnterForm = null; }, true);
    window.addEventListener("keydown", event => {
        implicitEnterForm = null;
        if (event.key !== "Enter" || event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey) return;
        const target = event.target;
        if (!(target instanceof HTMLElement) || !(isControl(target) || target.matches(widgetSelector))) return;
        if (target instanceof HTMLInputElement && ["button", "submit", "reset", "image"].includes(target.type)) return;
        if (target.closest('[data-aypi-enter="native"],.ProseMirror,[contenteditable=true]')) return;
        const scope = scopeFor(target);
        if (!scope || target.matches(":disabled,[aria-disabled=true]")) return;
        implicitEnterForm = scope instanceof HTMLFormElement ? scope : null;
        if (target.getAttribute("aria-expanded") === "true") return; // accept an autocomplete choice first
        if (target.closest(".fp-custom-select.is-open,.pm-custom-select.is-open")) return;
        if (event.shiftKey && target instanceof HTMLTextAreaElement) return;
        const stops = fields(scope);
        const index = stops.findIndex(field => field === target || constraint(field) === target || field instanceof HTMLInputElement && target instanceof HTMLInputElement && target.type === "radio" && target.name && field.type === "radio" && field.name === target.name && field.form === target.form);
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat) return; // holding Enter must not walk through and save the entire sheet
        if (index < 0) {
            // Readonly fields can still receive native Tab/click focus. They
            // must advance too, never fall back to an implicit form submit.
            const next = event.shiftKey ? stops.filter(field => order(field, target) < 0).pop() : stops.find(field => order(field, target) > 0);
            (next || stops[event.shiftKey ? 0 : stops.length - 1])?.focus();
            return;
        }
        const next = stops[index + (event.shiftKey ? -1 : 1)];
        const passwordReady = target instanceof HTMLInputElement && target.type === "password" &&
            stops.slice(index + 1).every(field => field instanceof HTMLInputElement && field.type === "checkbox");
        if (next && !(passwordReady && !event.shiftKey)) {
            next.focus();
            return;
        }
        if (event.shiftKey || submitting.has(scope)) return;
        // Commit native change/blur handlers before validating/saving the last field.
        target.blur();
        if (!scope.isConnected || !validate(scope)) return;
        const button = submitter(scope);
        if (!button || !enabled(button)) {
            if (target.isConnected) target.focus();
            return;
        }
        submitting.add(scope);
        setTimeout(() => submitting.delete(scope), 350);
        if (target.isConnected) target.focus({preventScroll: true});
        approvedSubmit = scope;
        try {
            button.click(); // preserve each module's existing validation and save handlers
        } finally {
            approvedSubmit = null;
        }
    }, true);
}

/** All local AyPi windows, reloads and local iframe documents use the same keyboard navigation. */
export function installWindowFormEnterNavigation(win: BrowserWindow) {
    const install = (frame: WebFrameMain) => {
        if (win.isDestroyed() || win.webContents.isDestroyed() || frame.isDestroyed() || !frame.url.startsWith("file:")) return;
        void frame.executeJavaScript(`(${installFormEnterNavigation.toString()})()`).catch(error => {
            if (!win.isDestroyed()) console.error("AyPi: impossibile inizializzare la navigazione dei form", error);
        });
    };
    win.webContents.on("dom-ready", () => install(win.webContents.mainFrame));
    win.webContents.on("frame-created", (_event, {frame}) => frame.on("dom-ready", () => install(frame)));
}
