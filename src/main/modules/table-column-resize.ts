import type { BrowserWindow, WebFrameMain } from "electron";

/** Self-contained: installed in every local module, including dynamically built dialogs. */
export function installTableColumnResize() {
    const installed = Symbol.for("aypi.table-column-resize");
    if (document[installed]) return;
    document[installed] = true;
    const gripClass = "aypi-column-resizer",
        storageKey = "aypi.table-widths.v1";
    const excluded =
        ".ProseMirror,.quality-document-footer,.quality-document-heading,.cycle-sheet,[data-aypi-column-resize='off']";
    type Header = { cell: HTMLTableCellElement; start: number; end: number };
    type State = {
        table: HTMLTableElement;
        key: string;
        headers: Header[];
        count: number;
        widths?: number[];
        original?: {
            table: string | null;
            groups: string;
            cells: Map<HTMLElement, string | null>;
        };
    };
    const states = new WeakMap<HTMLTableElement, State>();
    const grips = new WeakSet<HTMLElement>();
    const active = new Set<State>();
    let saved: Record<string, number[]> = {};
    try {
        const value = JSON.parse(localStorage.getItem(storageKey) || "{}");
        if (value && typeof value === "object" && !Array.isArray(value))
            saved = value;
    } catch {
        /* Unavailable storage never blocks tables. */
    }
    const style = document.createElement("style");
    style.textContent = `
      .${gripClass}{position:absolute!important;right:0!important;top:0!important;bottom:0!important;width:7px!important;height:auto!important;cursor:col-resize!important;touch-action:none;user-select:none;z-index:8;padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important}
      .${gripClass}:hover,.${gripClass}:focus-visible{background:var(--ops-accent,var(--accent,#999))!important;opacity:.65;outline:1px solid currentColor;outline-offset:-1px}
      html.aypi-resizing-columns,html.aypi-resizing-columns *{cursor:col-resize!important;user-select:none!important}
      table[data-aypi-resized] > :is(thead,tbody,tfoot) > tr > :is(th,td){overflow:hidden;text-overflow:ellipsis}
      @media print{.${gripClass}{display:none!important}}
    `;
    document.head.append(style);
    const label = (cell: HTMLTableCellElement) => {
        const clone = cell.cloneNode(true) as HTMLElement;
        clone
            .querySelectorAll(`.${gripClass},.sort-marker,[aria-hidden='true']`)
            .forEach((node) => node.remove());
        return (cell.dataset.sortKey || clone.textContent || "")
            .replace(/[↑↓↕]\s*\d*/g, "")
            .trim();
    };
    function headers(table: HTMLTableElement) {
        const rows = table.tHead
            ? Array.from(table.tHead.rows)
            : Array.from(table.rows).slice(0, 1);
        const grid: boolean[][] = [],
            items: Header[] = [];
        rows.forEach((row, y) => {
            grid[y] ||= [];
            let x = 0;
            for (const cell of Array.from(row.cells)) {
                while (grid[y][x]) x++;
                const end = x + cell.colSpan;
                for (
                    let r = y;
                    r < y + (cell.rowSpan || rows.length - y);
                    r++
                ) {
                    grid[r] ||= [];
                    for (let c = x; c < end; c++) grid[r][c] = true;
                }
                if (cell.tagName === "TH" || table.tHead)
                    items.push({ cell, start: x, end });
                x = end;
            }
        });
        return { items, count: Math.max(0, ...grid.map((row) => row.length)) };
    }
    function keyFor(table: HTMLTableElement, items: Header[]) {
        // Theme, sorting order and row contents never form part of a view's identity.
        const scope = table.parentElement?.closest("[id],[data-view]");
        const peers = scope
            ? Array.from(scope.querySelectorAll("table"))
            : Array.from(document.querySelectorAll("table"));
        return JSON.stringify([
            location.pathname,
            table.id || [
                scope?.id || scope?.getAttribute("data-view") || "",
                peers.indexOf(table),
            ],
            items.map((h) => [label(h.cell), h.start, h.end]),
        ]);
    }
    function measure(state: State) {
        const edges: number[] = [];
        for (const h of state.headers) {
            const rect = h.cell.getBoundingClientRect();
            if (!rect.width) continue;
            // Sticky cells have viewport offsets; their width is still intrinsic.
            if (h.end - h.start === 1) edges[h.start] = rect.width;
        }
        const fallback =
            state.table.getBoundingClientRect().width / state.count;
        // For grouped headers with no leaf heading, split only the unknown widths.
        for (const h of state.headers) {
            const missing = Array.from(
                { length: h.end - h.start },
                (_, i) => h.start + i,
            ).filter((i) => !edges[i]);
            if (missing.length) {
                const known = edges
                    .slice(h.start, h.end)
                    .reduce((n, w) => n + (w || 0), 0);
                const width =
                    (h.cell.getBoundingClientRect().width - known) /
                    missing.length;
                for (const i of missing)
                    edges[i] = width > 0 ? width : fallback;
            }
        }
        return Array.from({ length: state.count }, (_, i) =>
            Math.max(36, edges[i] || fallback || 100),
        );
    }
    function remember(state: State) {
        saved[state.key] = state.widths!.slice();
        try {
            localStorage.setItem(storageKey, JSON.stringify(saved));
        } catch {
            /* Private/unavailable storage. */
        }
    }
    function pinOffsets(state: State) {
        const offsets = [0];
        for (const width of state.widths!)
            offsets.push(offsets[offsets.length - 1] + width);
        const pinned = new Set<number>();
        for (const h of state.headers) {
            const css = getComputedStyle(h.cell);
            if (css.position === "sticky" && css.left !== "auto")
                pinned.add(h.start);
        }
        const first = state.table.tBodies[0]?.rows[0];
        if (first) {
            let index = 0;
            for (const cell of Array.from(first.cells)) {
                const css = getComputedStyle(cell);
                if (css.position === "sticky" && css.left !== "auto")
                    pinned.add(index);
                index += cell.colSpan;
            }
        }
        for (const cell of state.original!.cells.keys())
            if (!cell.isConnected) state.original!.cells.delete(cell);
        if (!pinned.size) return;
        const move = (cell: HTMLTableCellElement, index: number) => {
            if (!state.original!.cells.has(cell))
                state.original!.cells.set(cell, cell.getAttribute("style"));
            cell.style.setProperty("left", offsets[index] + "px", "important");
        };
        for (const h of state.headers) {
            const css = getComputedStyle(h.cell);
            if (css.position === "sticky" && css.left !== "auto")
                move(h.cell, h.start);
        }
        for (const row of Array.from(state.table.rows)) {
            if (row.parentElement === state.table.tHead) continue;
            let index = 0;
            for (const cell of Array.from(row.cells)) {
                if (pinned.has(index)) move(cell, index);
                index += cell.colSpan;
            }
        }
    }
    function apply(state: State) {
        if (
            !state.widths ||
            !state.table.isConnected ||
            !state.table.getBoundingClientRect().width
        )
            return;
        if (!state.original) {
            state.original = {
                table: state.table.getAttribute("style"),
                groups: Array.from(state.table.children)
                    .filter((el) => el.tagName === "COLGROUP")
                    .map((el) => el.outerHTML)
                    .join(""),
                cells: new Map(),
            };
        }
        let group = state.table.querySelector<HTMLTableColElement>(
            ":scope > colgroup[data-aypi-columns]",
        );
        if (!group || group.children.length !== state.count) {
            state.table
                .querySelectorAll(":scope > colgroup")
                .forEach((el) => el.remove());
            group = document.createElement("colgroup");
            group.dataset.aypiColumns = "";
            for (let i = 0; i < state.count; i++)
                group.append(document.createElement("col"));
            state.table.insertBefore(
                group,
                state.table.tHead ||
                    state.table.tBodies[0] ||
                    state.table.tFoot,
            );
        }
        Array.from(group.children).forEach((col: HTMLElement, i) =>
            col.style.setProperty(
                "width",
                state.widths![i] + "px",
                "important",
            ),
        );
        const spacing = getComputedStyle(state.table);
        const extra =
            spacing.borderCollapse === "collapse"
                ? 0
                : (parseFloat(spacing.borderSpacing) || 0) * (state.count + 1);
        const width = state.widths.reduce((n, w) => n + w, extra) + "px";
        for (const property of ["width", "min-width", "max-width"])
            state.table.style.setProperty(property, width, "important");
        state.table.style.setProperty("table-layout", "fixed", "important");
        state.table.dataset.aypiResized = "";
        active.add(state);
        pinOffsets(state);
        for (const h of state.headers) {
            const grip = h.cell.querySelector<HTMLElement>(
                `:scope > .${gripClass}`,
            );
            grip?.setAttribute(
                "aria-valuenow",
                String(Math.round(state.widths[h.end - 1])),
            );
        }
    }
    function resize(state: State, index: number, width: number) {
        state.widths ||= measure(state);
        state.widths[index] = Math.max(36, Math.min(5000, width));
        apply(state);
    }
    function restore(state: State) {
        if (!state.original) return;
        const original = state.original;
        if (original.table === null) state.table.removeAttribute("style");
        else state.table.setAttribute("style", original.table);
        state.table
            .querySelectorAll(":scope > colgroup")
            .forEach((el) => el.remove());
        state.table.insertAdjacentHTML("afterbegin", original.groups);
        for (const [cell, value] of original.cells)
            if (value === null) cell.removeAttribute("style");
            else cell.setAttribute("style", value);
        delete state.table.dataset.aypiResized;
    }
    function fit(state: State, index: number) {
        // Measure natural cell contents outside the constrained screen layout.
        const probe = document.createElement("table");
        probe.style.cssText =
            "position:fixed;left:-100000px;top:0;visibility:hidden;width:max-content!important;min-width:0!important;max-width:none!important;table-layout:auto!important";
        probe.dataset.aypiColumnResize = "off";
        for (const row of Array.from(state.table.rows)) {
            let x = 0;
            for (const cell of Array.from(row.cells)) {
                if (x === index && cell.colSpan === 1) {
                    const clone = cell.cloneNode(true) as HTMLElement,
                        css = getComputedStyle(cell);
                    clone.removeAttribute("id");
                    clone
                        .querySelectorAll(`.${gripClass}`)
                        .forEach((el) => el.remove());
                    clone.style.cssText = `font:${css.font};padding:${css.padding};border:${css.border};box-sizing:border-box;white-space:nowrap;position:static;width:auto!important;min-width:0!important;max-width:none!important`;
                    const tr = probe.insertRow();
                    tr.append(clone);
                }
                x += cell.colSpan;
            }
        }
        document.body.append(probe);
        const width = probe.getBoundingClientRect().width + 8;
        probe.remove();
        resize(state, index, width);
        remember(state);
    }
    let drag: {
        state: State;
        index: number;
        x: number;
        width: number;
        pointer: number;
        grip: HTMLElement;
        before: number[];
    } | null = null;
    function finish(cancel = false) {
        if (!drag) return;
        const current = drag;
        drag = null;
        if (cancel) {
            current.state.widths = current.before;
            apply(current.state);
        } else remember(current.state);
        if (current.grip.hasPointerCapture(current.pointer))
            current.grip.releasePointerCapture(current.pointer);
        document.documentElement.classList.remove("aypi-resizing-columns");
    }
    document.addEventListener(
        "pointermove",
        (event) => {
            if (drag && event.pointerId === drag.pointer)
                resize(
                    drag.state,
                    drag.index,
                    drag.width + event.clientX - drag.x,
                );
        },
        true,
    );
    document.addEventListener(
        "pointerup",
        (event) => {
            if (drag && event.pointerId === drag.pointer) finish();
        },
        true,
    );
    document.addEventListener("pointercancel", () => finish(true), true);
    window.addEventListener("blur", () => finish());
    document.addEventListener(
        "keydown",
        (event) => {
            if (drag && event.key === "Escape") {
                event.preventDefault();
                event.stopImmediatePropagation();
                finish(true);
            }
        },
        true,
    );
    // Capture before the module's delegated sorting/context handlers.
    for (const name of [
        "click",
        "dblclick",
        "contextmenu",
        "mousedown",
    ] as const)
        document.addEventListener(
            name,
            (event) => {
                const grip = (event.target as Element)?.closest?.(
                    `.${gripClass}`,
                );
                if (grip) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    if (name === "dblclick") {
                        const cell = grip.parentElement as HTMLTableCellElement;
                        const state = states.get(cell.closest("table")!);
                        const header = state?.headers.find(
                            (h) => h.cell === cell,
                        );
                        if (header) fit(state!, header.end - 1);
                    }
                }
            },
            true,
        );
    function attach(state: State) {
        for (const h of state.headers) {
            const existing = h.cell.querySelector<HTMLElement>(
                `:scope > .${gripClass}`,
            );
            if (existing && grips.has(existing)) continue;
            existing?.remove();
            if (getComputedStyle(h.cell).position === "static")
                h.cell.style.position = "relative";
            const grip = document.createElement("span");
            grips.add(grip);
            grip.className = gripClass;
            grip.tabIndex = 0;
            grip.setAttribute("role", "separator");
            grip.setAttribute("aria-orientation", "vertical");
            grip.setAttribute("aria-valuemin", "36");
            grip.setAttribute("aria-valuemax", "5000");
            grip.setAttribute(
                "aria-label",
                "Larghezza colonna " + label(h.cell),
            );
            grip.title =
                "Trascina per ridimensionare · Doppio clic per adattare al contenuto · Frecce per regolare";
            grip.addEventListener("pointerdown", (event) => {
                if (event.button !== 0) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                state.widths ||= measure(state);
                grip.focus({ preventScroll: true });
                drag = {
                    state,
                    index: h.end - 1,
                    x: event.clientX,
                    width: state.widths[h.end - 1],
                    pointer: event.pointerId,
                    grip,
                    before: state.widths.slice(),
                };
                grip.setPointerCapture(event.pointerId);
                document.documentElement.classList.add("aypi-resizing-columns");
            });
            grip.addEventListener("keydown", (event) => {
                if (!["ArrowLeft", "ArrowRight", "Enter"].includes(event.key))
                    return;
                event.preventDefault();
                event.stopImmediatePropagation();
                if (event.key === "Enter") fit(state, h.end - 1);
                else {
                    state.widths ||= measure(state);
                    resize(
                        state,
                        h.end - 1,
                        state.widths[h.end - 1] +
                            (event.key === "ArrowLeft" ? -1 : 1) *
                                (event.shiftKey ? 1 : 10),
                    );
                    remember(state);
                }
            });
            h.cell.append(grip);
        }
    }
    let scheduled = false,
        printing = false;
    function scan() {
        scheduled = false;
        if (printing) return;
        observer.disconnect();
        for (const state of active)
            if (!state.table.isConnected) active.delete(state);
        for (const table of Array.from(document.querySelectorAll("table"))) {
            if (table.closest(excluded) || !table.getBoundingClientRect().width)
                continue;
            const result = headers(table);
            if (!result.items.length || !result.count) continue;
            const key = keyFor(table, result.items);
            let state = states.get(table);
            if (!state || state.key !== key) {
                if (state) {
                    restore(state);
                    active.delete(state);
                    table
                        .querySelectorAll(`.${gripClass}`)
                        .forEach((el) => el.remove());
                }
                state = {
                    table,
                    key,
                    headers: result.items,
                    count: result.count,
                };
                const widths = saved[key];
                if (
                    Array.isArray(widths) &&
                    widths.length === result.count &&
                    widths.every(
                        (w) => Number.isFinite(w) && w >= 36 && w <= 5000,
                    )
                )
                    state.widths = widths.slice();
                states.set(table, state);
            } else state.headers = result.items;
            attach(state);
            if (state.widths) apply(state);
        }
        observer.observe(document.documentElement, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: [
                "hidden",
                "class",
                "open",
                "style",
                "colspan",
                "rowspan",
            ],
        });
    }
    function schedule() {
        if (!scheduled) {
            scheduled = true;
            requestAnimationFrame(scan);
        }
    }
    const observer = new MutationObserver((records) => {
        if (
            records.some(
                (record) =>
                    record.type !== "attributes" ||
                    record.attributeName !== "style" ||
                    !(record.target as Element).closest("table") ||
                    (record.target instanceof HTMLTableElement &&
                        !states.has(record.target)),
            )
        )
            schedule();
    });
    window.addEventListener("resize", schedule);
    // Print the original module layout; screen preferences never change a certified form.
    window.addEventListener("beforeprint", () => {
        printing = true;
        observer.disconnect();
        for (const state of active) restore(state);
    });
    window.addEventListener("afterprint", () => {
        printing = false;
        scan();
    });
    scan();
}

export function installWindowTableColumnResize(win: BrowserWindow) {
    const install = (frame: WebFrameMain) => {
        if (
            win.isDestroyed() ||
            win.webContents.isDestroyed() ||
            frame.isDestroyed() ||
            !frame.url.startsWith("file:")
        )
            return;
        void frame
            .executeJavaScript(`(${installTableColumnResize.toString()})()`)
            .catch((error) => {
                if (!win.isDestroyed())
                    console.error(
                        "AyPi: impossibile inizializzare il ridimensionamento colonne",
                        error,
                    );
            });
    };
    win.webContents.on("dom-ready", () => install(win.webContents.mainFrame));
    // MES/PLC and other embedded local modules must have the same interactions.
    win.webContents.on("frame-created", (_event, { frame }) =>
        frame.on("dom-ready", () => install(frame)),
    );
}
