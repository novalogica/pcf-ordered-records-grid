/** @jest-environment jsdom */
import * as React from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { GridSnapshot, buildSnapshot } from "../OrderedRecordsGrid/lib/dataset";
import { ReorderHost, useReorder } from "../OrderedRecordsGrid/hooks/useReorder";
import { useRowDrag } from "../OrderedRecordsGrid/hooks/useRowDrag";
import { Translate } from "../OrderedRecordsGrid/lib/strings";
import { column, fakeDataset } from "./helpers";

const t: Translate = (key, ...args) => [key, ...args].join(" ");
const snapshotOf = (data: Record<string, number | null>, dataRevision = 0): GridSnapshot => buildSnapshot(fakeDataset({
    columns: [column("name", { isPrimary: true }), column("position", { alias: "orderColumn" })],
    rows: Object.entries(data).map(([id, position]) => ({ id, values: { name: id, position } })),
}), dataRevision);

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((_resolve, _reject) => { resolve = _resolve; reject = _reject; });
    return { promise, resolve, reject };
}

const flush = async () => {
    await act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
};

function setup(initial: Record<string, number | null> = { a: 1, b: 2, c: 3 }) {
    const data = { ...initial };
    const read = jest.fn(async (id: string) => data[id]);
    const write = jest.fn(async (id: string, position: number) => { data[id] = position; });
    const host = {
        createStore: jest.fn(() => ({ readPosition: read, writePosition: write })),
        confirm: jest.fn(async () => true),
        refresh: jest.fn(),
        setSelectedRecordIds: jest.fn(),
    };
    let snapshot = snapshotOf(data);
    let disabled = false;
    let api!: ReturnType<typeof useReorder>;
    function Harness({ value, readOnly, adapter }: { value: GridSnapshot; readOnly: boolean; adapter: ReorderHost }) {
        api = useReorder(value, adapter, t, readOnly);
        return null;
    }
    const view = () => <Harness value={snapshot} readOnly={disabled} adapter={host} />;
    const ui = render(view());
    const update = (patch: Partial<GridSnapshot> = {}, readOnly = disabled) => {
        snapshot = { ...snapshot, ...patch };
        disabled = readOnly;
        act(() => ui.rerender(view()));
    };
    const deliver = (next = data) => update(snapshotOf(next, snapshot.dataRevision + 1));
    const move = () => { act(() => { void api.move(0, 1); }); };
    const normalize = () => { act(() => { void api.normalize(); }); };
    return { get api() { return api; }, data, read, write, host, update, deliver, move, normalize, unmount: ui.unmount };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("operation eligibility and confirmation", () => {
    it("does not normalize a single record when its context becomes unsafe", async () => {
        const s = setup({ a: null });
        const dialog = deferred<boolean>();
        s.host.confirm.mockImplementation(() => dialog.promise);
        s.normalize();
        s.update({ hasExtraFilter: true });
        dialog.resolve(true); await flush();
        expect(s.write).not.toHaveBeenCalled();
        expect(s.api.message?.text).toBe("Error_PlanChanged");
    });

    it.each(["", "Network error"])("blocks direct move and normalize on load error %p", async (loadError) => {
        const s = setup({ a: 10, b: 20 });
        s.update({ loadError });
        s.move(); s.normalize(); await flush();
        expect(s.host.confirm).not.toHaveBeenCalled();
        expect(s.host.createStore).not.toHaveBeenCalled();
        s.update({ loadError: null });
        s.move(); await flush();
        expect(s.write).toHaveBeenCalledTimes(2);
    });

    it.each<Partial<GridSnapshot>>([
        { loading: true }, { hasExtraFilter: true }, { hasExtraFilter: null }, { orderColumn: null },
        { hasMissingRecords: true },
        snapshotOf(Object.fromEntries(Array.from({ length: 251 }, (_, i) => [String(i), i + 1]))),
        { paging: { hasNextPage: true, hasPreviousPage: false, totalResultCount: 5, pageSize: 3 } },
    ])("checks eligibility inside both commands: %p", async (patch) => {
        const s = setup({ a: 10, b: 20 });
        s.update(patch); s.move(); s.normalize(); await flush();
        expect(s.host.createStore).not.toHaveBeenCalled();
        expect(s.host.confirm).not.toHaveBeenCalled();
    });

    it.each<Partial<GridSnapshot>>([
        { entityType: "other" }, { orderColumn: "other" }, { hasExtraFilter: true }, { hasExtraFilter: null },
        { loading: true }, { loadError: "failed" }, { hasMissingRecords: true }, { dataRevision: 1 },
        snapshotOf({ a: 10, b: 20, c: null }),
    ])("rejects a confirmed plan after context change: %p", async (patch) => {
        const s = setup({ a: 10, b: 20 });
        const dialog = deferred<boolean>();
        s.host.confirm.mockImplementation(() => dialog.promise);
        s.normalize();
        expect(s.api.phase).toBe("confirming");
        s.move(); s.normalize();
        expect(s.host.confirm).toHaveBeenCalledTimes(1);
        s.update(patch);
        dialog.resolve(true); await flush();
        expect(s.write).not.toHaveBeenCalled();
        expect(s.api.phase).toBe("idle");
        expect(s.api.message?.text).toBe("Error_PlanChanged");
    });

    it("rejects a move confirmation after read-only changes and then reverts", async () => {
        const s = setup({ a: 1, b: 2, c: null, d: null });
        const dialog = deferred<boolean>();
        s.host.confirm.mockImplementation(() => dialog.promise);
        act(() => { void s.api.move(2, 1); });
        s.update({}, true); s.update({}, false);
        dialog.resolve(true); await flush();
        expect(s.write).not.toHaveBeenCalled();
        expect(s.api.message?.text).toBe("Error_PlanChanged");
    });

    it("allows selection-only renders during confirmation", async () => {
        const s = setup({ a: 10, b: 20 });
        const dialog = deferred<boolean>();
        s.host.confirm.mockImplementation(() => dialog.promise);
        s.normalize(); s.update({ selectedIds: ["a"] });
        dialog.resolve(true); await flush();
        expect(s.write).toHaveBeenCalledTimes(2);
    });

    it("recovers from rejected confirmation without writes or refresh", async () => {
        const s = setup({ a: 10, b: 20 });
        s.host.confirm.mockRejectedValueOnce(new Error("Dialog unavailable"));
        s.normalize(); await flush();
        expect(s.api.busy).toBe(false);
        expect(s.api.message?.text).toContain("Dialog unavailable");
        expect(s.write).not.toHaveBeenCalled();
        expect(s.host.refresh).not.toHaveBeenCalled();
        s.normalize(); await flush();
        expect(s.write).toHaveBeenCalledTimes(2);
    });

    it("recovers from store creation failure and from cancellation", async () => {
        const s = setup();
        s.host.createStore.mockImplementationOnce(() => { throw new Error("Store unavailable"); });
        s.move(); await flush();
        expect(s.api.busy).toBe(false);
        expect(s.api.message?.text).toContain("Store unavailable");
        expect(s.write).not.toHaveBeenCalled();
        s.move(); await flush();
        expect(s.write).toHaveBeenCalledTimes(2);

        const cancelled = setup({ a: 10, b: 20 });
        cancelled.host.confirm.mockResolvedValue(false);
        cancelled.normalize(); await flush();
        expect(cancelled.api.busy).toBe(false);
        expect(cancelled.write).not.toHaveBeenCalled();
    });

    it("does not save when unmounted during confirmation", async () => {
        const s = setup({ a: 10, b: 20 });
        const dialog = deferred<boolean>();
        s.host.confirm.mockImplementation(() => dialog.promise);
        s.normalize(); s.unmount(); dialog.resolve(true); await flush();
        expect(s.write).not.toHaveBeenCalled();
    });
});

describe("save and refresh reconciliation", () => {
    it("revalidates after preflight reads and before the first write", async () => {
        const s = setup(); const gate = deferred<number>();
        s.read.mockImplementationOnce(() => gate.promise);
        s.move(); await flush();
        s.update({}, true);
        gate.resolve(2); await flush();
        expect(s.write).not.toHaveBeenCalled();
        expect(s.api.busy).toBe(false);
        expect(s.api.message?.text).toBe("Error_PlanChanged");
        expect(s.host.refresh).not.toHaveBeenCalled();
    });

    it("does not unlock on changed positions or selection without a host data delivery", async () => {
        const s = setup(); s.move(); await flush();
        expect(s.api.phase).toBe("refreshing");
        s.update({ ...snapshotOf(s.data), selectedIds: ["b"] });
        expect(s.api.busy).toBe(true);
        s.move(); await flush();
        expect(s.write).toHaveBeenCalledTimes(2);
        s.deliver();
        expect(s.api.busy).toBe(false);
        expect(s.api.message).toBeNull();
    });

    it("keeps the lock after timeout and recovers only on fresh data", async () => {
        const s = setup(); s.move(); await flush();
        act(() => jest.advanceTimersByTime(15000));
        expect(s.api.phase).toBe("blocked");
        expect(s.api.message?.text).toBe("Error_Refresh");
        act(() => s.api.dismissMessage());
        expect(s.api.message).not.toBeNull();
        s.update({ selectedIds: ["a"] }); s.move(); s.normalize(); await flush();
        expect(s.write).toHaveBeenCalledTimes(2);
        expect(s.host.refresh).toHaveBeenCalledTimes(1);
        s.deliver();
        expect(s.api.busy).toBe(false);
        expect(s.api.message?.text).toBe("Status_Refreshed");
    });

    it("reports fresh but unexpected server results, including unchanged positions", async () => {
        const s = setup(); s.move(); await flush();
        s.deliver({ a: 1, b: 2, c: 3 });
        expect(s.api.busy).toBe(false);
        expect(s.api.message?.text).toBe("Error_RefreshChanged");
        expect(s.api.rows.map((r) => r.position)).toEqual([1, 2, 3]);
        expect(s.api.announcement).toBe("");
    });

    it("reports changes outside the updated range", async () => {
        const s = setup(); s.move(); await flush();
        s.deliver({ ...s.data, c: 20 });
        expect(s.api.message?.text).toBe("Error_RefreshChanged");
    });

    it("keeps the lock after a thrown refresh without retrying writes", async () => {
        const s = setup();
        s.host.refresh.mockImplementation(() => { throw new Error("Refresh unavailable"); });
        s.move(); await flush();
        expect(s.api.phase).toBe("blocked");
        s.move(); await flush();
        expect(s.write).toHaveBeenCalledTimes(2);
        expect(s.host.refresh).toHaveBeenCalledTimes(1);
        s.deliver(); expect(s.api.busy).toBe(false);
    });

    it("keeps the lock through a refresh load error", async () => {
        const s = setup(); s.move(); await flush();
        s.update({ loadError: "Network error", dataRevision: 1 });
        expect(s.api.phase).toBe("blocked");
        s.update({ loadError: null });
        // A successful delivery is still required, not just clearing an error.
        expect(s.api.busy).toBe(true);
        s.deliver(); expect(s.api.busy).toBe(false);
    });

    it("holds the lock after partial failure until a fresh delivery", async () => {
        const s = setup();
        s.write.mockImplementationOnce(async (id, value) => { s.data[id] = value; });
        s.write.mockRejectedValueOnce(new Error("Denied"));
        s.move(); await flush();
        expect(s.api.phase).toBe("refreshing");
        expect(s.api.message?.text).toContain("Denied");
        s.move(); await flush(); expect(s.write).toHaveBeenCalledTimes(2);
        s.deliver(); expect(s.api.busy).toBe(false);
        expect(s.api.message?.text).toContain("Denied");
    });

    it("reconciles a failed read even if the fresh sequence is identical", async () => {
        const s = setup(); s.read.mockRejectedValueOnce(new Error("Read failed"));
        s.move(); await flush();
        expect(s.api.busy).toBe(true);
        expect(s.write).not.toHaveBeenCalled();
        s.deliver(); expect(s.api.busy).toBe(false);
    });

    it("waits for an external load to finish before requesting its own refresh", async () => {
        const s = setup(); const gate = deferred<void>();
        s.write.mockImplementationOnce(async (id, value) => { await gate.promise; s.data[id] = value; });
        s.move(); await flush(); s.update({ loading: true });
        gate.resolve(); await flush();
        expect(s.host.refresh).not.toHaveBeenCalled();
        s.update({ loading: false, dataRevision: 1 });
        expect(s.host.refresh).toHaveBeenCalledTimes(1);
        expect(s.api.busy).toBe(true);
        s.deliver(); expect(s.api.busy).toBe(false);
    });

    it("does not refresh or retain a timer after unmount during a write", async () => {
        const s = setup(); const gate = deferred<void>();
        s.write.mockImplementationOnce(async () => gate.promise);
        s.move(); await flush(); s.unmount(); gate.resolve(); await flush();
        expect(s.host.refresh).not.toHaveBeenCalled();
        expect(jest.getTimerCount()).toBe(0);
    });
});

describe("drag invalidation", () => {
    it.each(["context", "disabled", "ids"])("cancels a drag when %s changes", (change) => {
        const move = jest.fn();
        function Harness({ ids, context, enabled }: { ids: string[]; context: string; enabled: boolean }) {
            const drag = useRowDrag(ids.map((id) => ({ id })), context, enabled, move);
            return <table><tbody>{ids.map((id, index) => <tr key={id} data-testid={id}
                onDragOver={(event) => drag.onRowDragOver(index, event)} onDrop={drag.onDrop}>
                <td draggable onDragStart={(event) => drag.onRowDragStart(index, event)}>{id}</td>
            </tr>)}</tbody></table>;
        }
        const ui = render(<Harness ids={["a", "b", "c"]} context="initial" enabled />);
        const transfer = { setData: jest.fn(), effectAllowed: "", dropEffect: "" };
        fireEvent.dragStart(ui.getByText("a"), { dataTransfer: transfer });
        fireEvent.dragOver(ui.getByTestId("c"), { dataTransfer: transfer, clientY: 1 });
        ui.rerender(<Harness ids={change === "ids" ? ["b", "a", "c"] : ["a", "b", "c"]}
            context={change === "context" ? "changed" : "initial"} enabled={change !== "disabled"} />);
        fireEvent.drop(ui.getByTestId("c"), { dataTransfer: transfer });
        expect(move).not.toHaveBeenCalled();
    });
});
