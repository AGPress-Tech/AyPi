/** Update read-only views without replacing the controls/rows the operator is using. */
const protectedNode = (node: Node) =>
    node instanceof Element &&
    node.matches(
        ".aypi-column-resizer,colgroup[data-aypi-columns],.sorting-bar",
    );
function nodeKey(node: Node): string {
    if (!(node instanceof HTMLElement)) return "";
    if (node.id) return "id:" + node.id;
    if (node.dataset.command)
        return (
            "command:" + node.dataset.command + ":" + (node.dataset.id || "")
        );
    if (node.dataset.kind && node.dataset.id)
        return "row:" + node.dataset.kind + ":" + node.dataset.id;
    for (const name of [
        "sheetGroup",
        "viewAnchor",
        "sheetStep",
        "id",
        "issue",
        "detail",
        "command",
        "folderOpen",
        "folderLink",
    ]) {
        if (node.dataset[name])
            return node.tagName + ":" + name + ":" + node.dataset[name];
    }
    return "";
}
function compatible(before: Node, after: Node) {
    return (
        before.nodeType === after.nodeType &&
        (!(before instanceof Element) ||
            (after instanceof Element && before.tagName === after.tagName)) &&
        nodeKey(before) === nodeKey(after)
    );
}
function patch(before: Node, after: Node) {
    if (before instanceof Element && after instanceof Element) {
        // Sorting owns these buttons, and the column resizer owns its handles.
        if (
            before.tagName === "THEAD" &&
            before.querySelectorAll("th,td").length ===
                after.querySelectorAll("th,td").length
        )
            return;
        const keep = (name: string) =>
            name.startsWith("data-aypi-") ||
            (name === "style" && before.matches("table,col,th,td"));
        for (const attribute of Array.from(before.attributes))
            if (!after.hasAttribute(attribute.name) && !keep(attribute.name))
                before.removeAttribute(attribute.name);
        for (const attribute of Array.from(after.attributes))
            if (
                before.getAttribute(attribute.name) !== attribute.value &&
                !keep(attribute.name)
            )
                before.setAttribute(attribute.name, attribute.value);
        patchChildren(before, after);
    } else if (before.nodeValue !== after.nodeValue)
        before.nodeValue = after.nodeValue;
}
function patchChildren(host: Node, next: Node) {
    const remaining: Node[] = Array.from(host.childNodes).filter(
        (node) => !protectedNode(node),
    );
    const keyed = new Map(
        remaining
            .map((node) => [nodeKey(node), node])
            .filter(([key]) => !!key) as [string, Node][],
    );
    let previous: Node | null = null;
    for (const wanted of Array.from(next.childNodes)) {
        const key = nodeKey(wanted);
        let current = key
            ? keyed.get(key)
            : remaining.find(
                  (node) => !nodeKey(node) && compatible(node, wanted),
              );
        if (current && !compatible(current, wanted)) current = undefined;
        if (current) {
            const index = remaining.indexOf(current);
            if (index >= 0) remaining.splice(index, 1);
            keyed.delete(key);
            patch(current, wanted);
        } else current = wanted.cloneNode(true);
        let cursor = previous ? previous.nextSibling : host.firstChild;
        while (cursor && protectedNode(cursor)) cursor = cursor.nextSibling;
        if (cursor !== current) host.insertBefore(current, cursor);
        previous = current;
    }
    for (const stale of remaining) stale.parentNode?.removeChild(stale);
}
export function updateMoldMarkup(host: HTMLElement, html: string) {
    const template = document.createElement("template");
    // tbody/tr need their table parsing context.
    if (host instanceof HTMLTableSectionElement) {
        template.innerHTML = "<table><tbody>" + html + "</tbody></table>";
        patchChildren(host, template.content.querySelector("tbody")!);
    } else {
        template.innerHTML = html;
        patchChildren(host, template.content);
    }
}

/** Restore each surviving scroll surface by a visible row/group, not a stale node index. */
let preserving = false;
export function withMoldViewContinuity(run: () => void) {
    if (preserving) {
        run();
        return;
    }
    preserving = true;
    try {
        const focused =
            document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null;
        const sortHeader = focused?.closest<HTMLElement>("th[data-sort-key]");
        const focusTable = sortHeader?.closest("table")?.id,
            focusSort = sortHeader?.dataset.sortKey;
        const editable =
            focused instanceof HTMLInputElement ||
            focused instanceof HTMLTextAreaElement;
        const caret =
            editable && focused.selectionStart != null
                ? {
                      start: focused.selectionStart,
                      end: focused.selectionEnd!,
                      direction: focused.selectionDirection || "none",
                  }
                : null;
        const selection = window.getSelection(),
            ranges = selection
                ? Array.from({ length: selection.rangeCount }, (_, i) =>
                      selection.getRangeAt(i).cloneRange(),
                  )
                : [];
        const position = { left: window.scrollX, top: window.scrollY };
        const surfaces = Array.from(
            document.querySelectorAll<HTMLElement>(
                ".table-scroll,.mold-detail-table,.dialog-content,.mold-annual-scroll,#fields",
            ),
        );
        const saved = surfaces.map((element) => {
            const rect = element.getBoundingClientRect();
            const selector = element.matches(".table-scroll,.mold-detail-table")
                ? "tbody>tr[data-id],tbody>tr[data-issue]"
                : "[data-sheet-group],[data-view-anchor]";
            const anchor = element.scrollTop
                ? Array.from(
                      element.querySelectorAll<HTMLElement>(selector),
                  ).find(
                      (node) =>
                          node.getBoundingClientRect().bottom > rect.top + 2,
                  )
                : undefined;
            return {
                element,
                top: element.scrollTop,
                left: element.scrollLeft,
                anchor,
                offset: anchor
                    ? anchor.getBoundingClientRect().top - rect.top
                    : 0,
            };
        });
        run();
        if (focused?.isConnected && document.activeElement !== focused)
            focused.focus({ preventScroll: true });
        else if (focused && !focused.isConnected && focusTable && focusSort) {
            document
                .getElementById(focusTable)
                ?.querySelector<HTMLElement>(
                    `th[data-sort-key="${CSS.escape(focusSort)}"] button`,
                )
                ?.focus({ preventScroll: true });
        }
        if (caret && focused?.isConnected)
            (focused as HTMLInputElement).setSelectionRange(
                caret.start,
                caret.end,
                caret.direction as "forward" | "backward" | "none",
            );
        if (
            !editable &&
            selection &&
            ranges.length &&
            ranges.every(
                (range) =>
                    range.startContainer.isConnected &&
                    range.endContainer.isConnected,
            )
        ) {
            selection.removeAllRanges();
            for (const range of ranges) selection.addRange(range);
        }
        for (const item of saved) {
            if (!item.element.isConnected) continue;
            const delta = item.anchor?.isConnected
                ? item.anchor.getBoundingClientRect().top -
                  item.element.getBoundingClientRect().top -
                  item.offset
                : 0;
            item.element.scrollTop = item.anchor?.isConnected
                ? item.element.scrollTop + delta
                : item.top;
            item.element.scrollLeft = item.left;
        }
        if (window.scrollX !== position.left || window.scrollY !== position.top)
            window.scrollTo(position.left, position.top);
    } finally {
        preserving = false;
    }
}

export function mountMoldNavigation(content: HTMLElement, dock: HTMLElement) {
    const source = content.querySelector<HTMLElement>(".mold-sheet-steps");
    if (source) {
        updateMoldMarkup(dock, source.innerHTML);
        source.remove();
    }
    dock.hidden = !dock.children.length;
}
