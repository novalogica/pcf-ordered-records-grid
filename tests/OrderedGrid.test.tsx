/**
 * @jest-environment jsdom
 */
import * as React from "react";
import * as fs from "fs";
import * as path from "path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../OrderedRecordsGrid/App";
import { GridSnapshot, buildSnapshot } from "../OrderedRecordsGrid/lib/dataset";
import { PositionStore } from "../OrderedRecordsGrid/lib/save";
import { createTranslate } from "../OrderedRecordsGrid/lib/strings";
import { ReorderHost } from "../OrderedRecordsGrid/hooks/useReorder";
import { column, fakeDataset } from "./helpers";

// jsdom has no ResizeObserver; Fluent's MessageBar uses it for layout only.
class ResizeObserverStub {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
}
(window as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;

/** Real English strings, so the test also catches keys missing from the resx. */
const resx = fs.readFileSync(path.join(__dirname, "../OrderedRecordsGrid/strings/OrderedRecordsGrid.1033.resx"), "utf8");
const strings = new Map<string, string>();
for (const match of resx.matchAll(/<data name="([^"]+)"[^>]*>\s*<value>([\s\S]*?)<\/value>/g)) strings.set(match[1], match[2]);
const missing: string[] = [];
const t = createTranslate((key) => {
    if (!strings.has(key)) missing.push(key);
    return strings.get(key) ?? "";
});

const viewColumns = [
    column("nl_name", { isPrimary: true, displayName: "Name", order: 0 }),
    column("nl_order", { alias: "orderColumn", order: 1, displayName: "Order" }),
    column("nl_contact", { displayName: "Contact", order: 2, dataType: "Lookup.Simple" }),
];
/** Same data, but the view leaves the order column out. */
const columnsWithoutOrder = [viewColumns[0], column("nl_order", { alias: "orderColumn", order: -1, displayName: "Order" }), viewColumns[2]];
const contact = { id: { guid: "c-1" }, etn: "contact", name: "Miguel Costa" };

function snapshotFrom(data: Record<string, number | null>, paging = {}, columns = viewColumns): GridSnapshot {
    return buildSnapshot(
        fakeDataset({
            columns,
            rows: Object.entries(data).map(([id, nl_order]) => ({ id, values: { nl_name: `Item ${id}`, nl_order, nl_contact: contact } })),
            paging,
        })
    );
}

interface SetupOptions {
    failOn?: string;
    confirm?: boolean;
    holdWrites?: boolean;
    showMoveButtons?: boolean;
    paging?: object;
    orderInView?: boolean;
    maxVisibleRows?: number | null;
    columns?: ReturnType<typeof column>[];
    readOnly?: boolean;
    filterUnknown?: boolean;
}

/** A deferred write lets the test observe the UI while a save is in flight. */
function setup(initial: Record<string, number | null>, opts: SetupOptions = {}) {
    const data = { ...initial };
    const writes: string[] = [];
    let release: (() => void) | null = null;
    const store: PositionStore = {
        readPosition: async (id) => data[id] ?? null,
        writePosition: async (id, position) => {
            if (opts.holdWrites) await new Promise<void>((resolve) => (release = resolve));
            if (id === opts.failOn) throw { errorCode: 1, message: "Access denied" };
            writes.push(id);
            data[id] = position;
        },
    };
    const refresh = jest.fn();
    const confirm = jest.fn(async () => opts.confirm ?? true);
    const setSelectedRecordIds = jest.fn();
    const host: ReorderHost = { createStore: () => store, confirm, refresh, setSelectedRecordIds };
    const onOpen = jest.fn();
    const onOpenLookup = jest.fn();
    const view = (snapshot: GridSnapshot) => (
        <App
            snapshot={opts.filterUnknown ? { ...snapshot, hasExtraFilter: null } : snapshot}
            isControlDisabled={opts.readOnly ?? false}
            showMoveButtons={opts.showMoveButtons ?? true}
            host={host}
            t={t}
            onOpen={onOpen}
            onOpenLookup={onOpenLookup}
            maxVisibleRows={opts.maxVisibleRows ?? null}
        />
    );
    const columns = opts.columns ?? (opts.orderInView === false ? columnsWithoutOrder : viewColumns);
    const utils = render(view(snapshotFrom(data, opts.paging, columns)));
    /** Simulates the dataset refresh the control requested. */
    let dataRevision = 0;
    const deliverRefresh = () => act(() => void utils.rerender(view({ ...snapshotFrom(data, opts.paging, columns), dataRevision: ++dataRevision })));
    return { data, writes, refresh, confirm, setSelectedRecordIds, onOpen, onOpenLookup, deliverRefresh, release: () => release?.(), ...utils };
}

const bodyRows = () => screen.getAllByRole("row").slice(1);
const rowNames = () => bodyRows().map((row) => row.querySelector("td:nth-child(2)")?.textContent);
/** Text of the order column (third cell: lead, Name, Order). */
const positions = () => bodyRows().map((row) => row.querySelector("td:nth-child(3) span")?.textContent);
/** The ⋮⋮ handle: the only element of a row that starts a drag. */
const handle = (r: HTMLElement) => r.querySelector("td:first-child [draggable]") as HTMLElement;
const row = (name: string) => screen.getByRole("row", { name: new RegExp(`^${name},`) });

const flush = () =>
    act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });

const dataTransfer = () => ({ setData: jest.fn(), effectAllowed: "", dropEffect: "" });

afterAll(() => expect(missing).toEqual([]));

describe("lookup keyboard access and primary-column semantics", () => {
    it("puts only the active row lookups in the tab sequence and returns with Escape", () => {
        const { onOpen, onOpenLookup } = setup({ a: 1, b: 2 });
        const links = screen.getAllByRole("button", { name: "Contact: Miguel Costa" });
        expect(links.map((link) => link.tabIndex)).toEqual([0, -1]);
        act(() => row("Item a").focus());
        fireEvent.keyDown(row("Item a"), { key: "ArrowDown" });
        expect(links.map((link) => link.tabIndex)).toEqual([-1, 0]);
        act(() => links[1].focus());
        fireEvent.keyDown(links[1], { key: "Enter" });
        // Native button activation belongs to the browser, not the row handler.
        expect(onOpen).not.toHaveBeenCalled();
        fireEvent.click(links[1]);
        expect(onOpenLookup).toHaveBeenCalledWith(contact);
        fireEvent.keyDown(links[1], { key: "Escape" });
        expect(document.activeElement).toBe(row("Item b"));
        fireEvent.keyDown(row("Item b"), { key: "Enter" });
        expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "b" }));
    });

    it("updates the active row when a lookup receives focus by mouse", () => {
        setup({ a: 1, b: 2 });
        const links = screen.getAllByRole("button", { name: "Contact: Miguel Costa" });
        act(() => links[1].focus());
        expect(row("Item b").tabIndex).toBe(0);
        expect(row("Item a").tabIndex).toBe(-1);
        expect(links.map((link) => link.tabIndex)).toEqual([-1, 0]);
    });

    it("keeps lookup access and instructions when reordering is disabled", () => {
        setup({ a: 1, b: 2 }, { readOnly: true });
        expect(screen.getAllByRole("button", { name: "Contact: Miguel Costa" })[0].tabIndex).toBe(0);
        const description = document.getElementById(screen.getByRole("grid").getAttribute("aria-describedby") as string);
        expect(description?.textContent).toContain("Escape returns to the row");
        expect(description?.textContent).not.toContain("Changes are saved immediately");
    });

    it("opens the related record when a lookup is first and no primary column is present", () => {
        const { onOpen, onOpenLookup, setSelectedRecordIds } = setup({ a: 1, b: 2 }, {
            columns: [
                column("nl_contact", { displayName: "Contact", dataType: "Lookup.Simple", order: 0 }),
                column("nl_order", { alias: "orderColumn", order: 1 }),
            ],
        });
        const link = screen.getAllByRole("button", { name: "Contact: Miguel Costa" })[0];
        fireEvent.click(link);
        expect(onOpenLookup).toHaveBeenCalledWith(contact);
        expect(onOpen).not.toHaveBeenCalled();
        expect(setSelectedRecordIds).not.toHaveBeenCalled();
        fireEvent.keyDown(bodyRows()[0], { key: "Enter" });
        expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
    });

    it("uses a non-primary first column as a label without making it a link", () => {
        const { onOpen } = setup({ a: 1, b: 2 }, {
            columns: [column("nl_name", { order: 0 }), column("nl_order", { alias: "orderColumn", order: 1 })],
        });
        expect(screen.queryByRole("button", { name: "Item a" })).toBeNull();
        expect(row("Item a")).toBeTruthy();
        fireEvent.keyDown(row("Item a"), { key: "Enter" });
        expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
    });

    it("does not intercept Tab on a lookup, allowing normal exit from the grid", () => {
        setup({ a: 1, b: 2 });
        const link = screen.getAllByRole("button", { name: "Contact: Miguel Costa" })[0];
        act(() => link.focus());
        expect(fireEvent.keyDown(link, { key: "Tab" })).toBe(true);
        expect(fireEvent.keyDown(link, { key: "Tab", shiftKey: true })).toBe(true);
    });
});

describe("OrderedGrid layout", () => {
    it("explains an unknown filter and disables moves and normalization", () => {
        setup({ a: 10, b: 20 }, { filterUnknown: true });
        expect(screen.getByText(/The filter state could not be checked/)).toBeTruthy();
        expect(screen.queryByRole("button", { name: /Move Item/ })).toBeNull();
        expect(screen.queryByRole("button", { name: "Normalize order" })).toBeNull();
        expect(bodyRows().every((r) => handle(r).getAttribute("draggable") === "false")).toBe(true);
    });
    it("shows the order column at its place in the view and the move buttons last", () => {
        setup({ c: 3, n: null, a: 1, b: 2 });
        const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
        expect(headers.slice(1)).toEqual(["Name", "Order", "Contact", ""]);
        expect(screen.getAllByRole("columnheader").pop()?.getAttribute("aria-label")).toBe("Move");
        expect(rowNames()).toEqual(["Item a", "Item b", "Item c", "Item n"]);
        expect(positions()).toEqual(["1", "2", "3", "–"]);
        expect(screen.getByText(strings.get("Health_Irregular") as string)).toBeTruthy();
    });

    it("hides the order column when the view leaves it out, but keeps the move buttons", () => {
        setup({ a: 1, b: 2 }, { orderInView: false });
        const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
        expect(headers.slice(1)).toEqual(["Name", "Contact", ""]);
        expect(screen.getByRole("button", { name: "Move Item a down" })).toBeTruthy();
    });

    it("drags only from the handle and fills the width", () => {
        setup({ a: 1, b: 2 });
        expect(bodyRows().every((r) => r.getAttribute("draggable") === null)).toBe(true);
        expect(bodyRows().every((r) => handle(r).getAttribute("draggable") === "true")).toBe(true);
        expect((screen.getByRole("grid") as HTMLTableElement).style.minWidth).not.toBe("");
    });

    it("hides the move buttons when the property is off", () => {
        setup({ a: 1, b: 2 }, { showMoveButtons: false });
        expect(screen.queryByRole("button", { name: /Move/ })).toBeNull();
        expect(positions()).toEqual(["1", "2"]);
    });

    it("disables the edge buttons", () => {
        setup({ a: 1, b: 2 });
        expect((screen.getByRole("button", { name: "Move Item a up" }) as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole("button", { name: "Move Item b down" }) as HTMLButtonElement).disabled).toBe(true);
    });

    it("does not offer Normalize when the sequence is already 1..n", () => {
        setup({ a: 1, b: 2, c: 3 });
        expect(screen.queryByRole("button", { name: "Normalize order" })).toBeNull();
    });
});

describe("OrderedGrid reordering", () => {
    it("moves a row with the arrow button silently and shows the new positions at once", async () => {
        const { writes, data, refresh, deliverRefresh } = setup({ a: 1, b: 2, c: 3 });

        fireEvent.click(screen.getByRole("button", { name: "Move Item c up" }));
        expect(rowNames()).toEqual(["Item a", "Item c", "Item b"]);
        expect(positions()).toEqual(["1", "2", "3"]);
        await flush();

        expect(writes).toEqual(["c", "b"]);
        expect(data).toEqual({ a: 1, b: 3, c: 2 });
        expect(refresh).toHaveBeenCalledTimes(1);
        // No saving/saved notification.
        expect(screen.queryByText(/Saving order|Order saved|record\(s\) updated/i)).toBeNull();
        expect(screen.queryByRole("progressbar")).toBeNull();

        deliverRefresh();
        expect(rowNames()).toEqual(["Item a", "Item c", "Item b"]);
    });

    it("moves a row by dragging its handle", async () => {
        const { writes, data } = setup({ a: 1, b: 2, c: 3 });

        // jsdom rects are all zero, so hovering a row targets the gap after it.
        fireEvent.dragStart(handle(row("Item a")), { dataTransfer: dataTransfer() });
        fireEvent.dragOver(row("Item c"), { dataTransfer: dataTransfer(), clientY: 1 });
        fireEvent.drop(row("Item c"), { dataTransfer: dataTransfer() });
        expect(rowNames()).toEqual(["Item b", "Item c", "Item a"]);
        await flush();

        expect(writes).toEqual(["b", "c", "a"]);
        expect(data).toEqual({ a: 3, b: 1, c: 2 });
    });

    it("moves the focused row with Alt+Arrow, also without move buttons", async () => {
        const { data } = setup({ a: 1, b: 2, c: 3 }, { showMoveButtons: false });

        fireEvent.keyDown(row("Item a"), { key: "ArrowDown", altKey: true });
        await flush();
        expect(data).toEqual({ a: 2, b: 1, c: 3 });
    });

    it("ignores a second move while the first one is being saved", async () => {
        const { writes, release } = setup({ a: 1, b: 2, c: 3 }, { holdWrites: true });

        fireEvent.click(screen.getByRole("button", { name: "Move Item c up" }));
        await flush();
        expect((screen.getByRole("button", { name: "Move Item a down" }) as HTMLButtonElement).disabled).toBe(true);
        fireEvent.keyDown(row("Item a"), { key: "ArrowDown", altKey: true });

        for (let i = 0; i < 2; i++) {
            release();
            await flush();
        }
        expect(writes).toEqual(["c", "b"]);
    });

    it("on a partial failure shows an error, drops the optimistic order and refreshes", async () => {
        const { writes, refresh, deliverRefresh } = setup({ a: 1, b: 2, c: 3, d: 4 }, { failOn: "c" });

        fireEvent.click(screen.getByRole("button", { name: "Move Item d up" }));
        await flush();

        expect(writes).toEqual(["d"]);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(screen.getByText("The order was not saved.")).toBeTruthy();
        expect(screen.getByText(/Only 1 of 2 record\(s\) were updated before the error\..*Details: Access denied/)).toBeTruthy();

        deliverRefresh();
        // What the server really has now: d took position 3, c still has 3.
        expect(rowNames()).toEqual(["Item a", "Item b", "Item c", "Item d"]);
        expect(positions()).toEqual(["1", "2", "3", "3"]);
    });

    it("asks before renumbering records the user did not move, and does nothing on cancel", async () => {
        const { confirm, writes } = setup({ a: 1, b: 2, n: null, m: null }, { confirm: false });

        fireEvent.click(screen.getByRole("button", { name: "Move Item n up" }));
        await flush();

        expect(confirm).toHaveBeenCalledTimes(1);
        expect(writes).toEqual([]);
        expect(rowNames()).toEqual(["Item a", "Item b", "Item n", "Item m"]);
    });

    it("normalizes from the notice after confirmation", async () => {
        const { confirm, data, deliverRefresh } = setup({ a: 10, b: 10, c: null });

        fireEvent.click(screen.getByRole("button", { name: "Normalize order" }));
        await flush();

        expect(confirm).toHaveBeenCalledWith("Normalize order?", expect.stringContaining("3 record(s) will be renumbered"));
        expect(data).toEqual({ a: 1, b: 2, c: 3 });
        deliverRefresh();
        expect(screen.queryByRole("button", { name: "Normalize order" })).toBeNull();
    });

    it.each([null, 10])("normalizes a single record with position %p", async (position) => {
        const { data, confirm, deliverRefresh } = setup({ a: position });
        expect(screen.queryByRole("button", { name: /Move Item/ })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Normalize order" }));
        await flush();
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(data.a).toBe(1);
        deliverRefresh();
        expect(screen.queryByRole("button", { name: "Normalize order" })).toBeNull();
    });

    it("does not offer single-record normalization in read-only mode", () => {
        setup({ a: null }, { readOnly: true });
        expect(screen.queryByRole("button", { name: "Normalize order" })).toBeNull();
    });

    it("disables reordering and explains why when not every record is loaded", () => {
        setup({ a: 1, b: 2 }, { paging: { hasNextPage: true, totalResultCount: 300 } });
        expect(screen.getByText("Reordering is not available.")).toBeTruthy();
        expect(screen.getByText(/Only 2 of 300 records are loaded/)).toBeTruthy();
        expect(screen.queryByRole("button", { name: /Move/ })).toBeNull();
        expect(bodyRows().every((r) => handle(r).getAttribute("draggable") === "false")).toBe(true);
    });
});

describe("OrderedGrid selection and navigation", () => {
    it("reports failed lookup navigation without changing selection or order, and can retry", async () => {
        const s = setup({ a: 1, b: 2 });
        s.onOpenLookup.mockRejectedValueOnce(new Error("Access denied"));
        const link = screen.getAllByRole("button", { name: "Contact: Miguel Costa" })[0];
        fireEvent.click(link);
        await flush();
        expect(screen.getByText(/The record could not be opened.*Access denied/)).toBeTruthy();
        expect(s.writes).toEqual([]);
        expect(s.setSelectedRecordIds).not.toHaveBeenCalled();
        expect(rowNames()).toEqual(["Item a", "Item b"]);
        fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
        expect(screen.queryByText(/The record could not be opened/)).toBeNull();
        fireEvent.click(link);
        await flush();
        expect(screen.queryByText(/The record could not be opened/)).toBeNull();
        expect(s.onOpenLookup).toHaveBeenCalledTimes(2);
    });

    it("reports synchronous record-opening errors from Enter", async () => {
        const s = setup({ a: 1, b: 2 });
        s.onOpen.mockImplementationOnce(() => { throw new Error("Record unavailable"); });
        fireEvent.keyDown(row("Item a"), { key: "Enter" });
        await flush();
        expect(screen.getByText(/The record could not be opened.*Record unavailable/)).toBeTruthy();
    });

    it("ignores a late navigation rejection after a newer successful attempt", async () => {
        const s = setup({ a: 1, b: 2 });
        let reject!: (error: Error) => void;
        s.onOpenLookup.mockImplementationOnce(() => new Promise<void>((_resolve, _reject) => { reject = _reject; }));
        const link = screen.getAllByRole("button", { name: "Contact: Miguel Costa" })[0];
        fireEvent.click(link);
        fireEvent.click(link);
        await flush();
        await act(async () => reject(new Error("Old failure")));
        expect(screen.queryByText(/The record could not be opened/)).toBeNull();
    });
    it("selects with the checkbox, row click and select all, and tells the host", () => {
        const { setSelectedRecordIds } = setup({ a: 1, b: 2, c: 3 });

        fireEvent.click(screen.getByRole("checkbox", { name: "Select Item b" }));
        expect(setSelectedRecordIds).toHaveBeenLastCalledWith(["b"]);
        expect(screen.getByText("1 selected")).toBeTruthy();

        fireEvent.click(screen.getByRole("checkbox", { name: "Select Item c" }));
        expect(setSelectedRecordIds).toHaveBeenLastCalledWith(["b", "c"]);

        fireEvent.click(row("Item a"));
        expect(setSelectedRecordIds).toHaveBeenLastCalledWith(["a"]);
        expect(row("Item a").getAttribute("aria-selected")).toBe("true");

        fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
        expect(setSelectedRecordIds).toHaveBeenLastCalledWith(["a", "b", "c"]);
        expect(screen.getByText("3 record(s)")).toBeTruthy();
    });

    it("toggles selection with Space and opens with Enter or the link", () => {
        const { setSelectedRecordIds, onOpen } = setup({ a: 1, b: 2 });

        fireEvent.keyDown(row("Item b"), { key: " " });
        expect(setSelectedRecordIds).toHaveBeenLastCalledWith(["b"]);

        fireEvent.keyDown(row("Item a"), { key: "Enter" });
        expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a" }));

        fireEvent.click(screen.getByRole("button", { name: "Item b" }));
        expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "b" }));
        // Opening does not change the selection.
        expect(setSelectedRecordIds).toHaveBeenCalledTimes(1);
    });

    it("selects on click and opens on double-click, keeping the selection", () => {
        const { setSelectedRecordIds, onOpen } = setup({ a: 1, b: 2 });
        const target = row("Item b").querySelector("td:nth-child(3)") as HTMLElement;

        // Browser sequence for a double-click: click (detail 1), click (detail 2), dblclick.
        fireEvent.click(target, { detail: 1 });
        fireEvent.click(target, { detail: 2 });
        fireEvent.doubleClick(target);
        expect(setSelectedRecordIds).toHaveBeenCalledTimes(1);
        expect(setSelectedRecordIds).toHaveBeenLastCalledWith(["b"]);
        expect(onOpen).toHaveBeenCalledTimes(1);
        expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "b" }));
        expect(row("Item b").getAttribute("aria-selected")).toBe("true");
    });

    it("does not open the record when the checkbox, handle or arrows are double-clicked", () => {
        const { onOpen } = setup({ a: 1, b: 2 });
        fireEvent.doubleClick(screen.getByRole("checkbox", { name: /Item a/ }));
        fireEvent.doubleClick(handle(row("Item a")));
        fireEvent.doubleClick(screen.getByRole("button", { name: "Move Item a down" }));
        expect(onOpen).not.toHaveBeenCalled();
    });

    it("opens the related record from a lookup cell without changing the selection", () => {
        const { onOpenLookup, onOpen, setSelectedRecordIds } = setup({ a: 1, b: 2 });
        const link = row("Item b").querySelector("td:nth-child(4) button") as HTMLElement;
        expect(link.textContent).toBe("Miguel Costa");
        fireEvent.click(link);
        expect(onOpenLookup).toHaveBeenCalledWith(contact);
        expect(onOpen).not.toHaveBeenCalled();
        expect(setSelectedRecordIds).not.toHaveBeenCalled();
    });

    it("moves focus between rows with the arrow keys", () => {
        setup({ a: 1, b: 2, c: 3 });
        row("Item a").focus();
        fireEvent.keyDown(row("Item a"), { key: "ArrowDown" });
        expect(document.activeElement).toBe(row("Item b"));
        fireEvent.keyDown(row("Item b"), { key: "End" });
        expect(document.activeElement).toBe(row("Item c"));
    });
});
