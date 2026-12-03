import { GridSnapshot, MAX_PAGE_SIZE, buildSnapshot, canNormalize, getReorderBlock, reorderContextKey, toEntityReference } from "../OrderedRecordsGrid/lib/dataset";
import { formatString } from "../OrderedRecordsGrid/lib/strings";
import { column, fakeDataset } from "./helpers";

const viewColumns = [
    column("nl_code", { order: 1, visualSizeFactor: 9999 }),
    column("nl_name", { order: 0, isPrimary: true }),
    column("nl_hidden", { order: 2, isHidden: true }),
    // The property-set column: alias is the property-set name, not part of the view layout.
    column("nl_order", { alias: "orderColumn", order: -1, dataType: "Whole.None" }),
];

describe("buildSnapshot", () => {
    it("distinguishes failed filter inspection from an empty filter and recovers", () => {
        const dataset = fakeDataset({ columns: viewColumns, rows: [] });
        dataset.filtering.getFilter = () => { throw new Error("Unavailable"); };
        expect(buildSnapshot(dataset).hasExtraFilter).toBeNull();
        dataset.filtering.getFilter = () => ({ conditions: [], filterOperator: 0, filters: [] });
        expect(buildSnapshot(dataset).hasExtraFilter).toBe(false);
    });

    it("treats an unavailable filter API as unknown", () => {
        const dataset = fakeDataset({ columns: viewColumns, rows: [] });
        Object.defineProperty(dataset, "filtering", { value: undefined });
        expect(buildSnapshot(dataset).hasExtraFilter).toBeNull();
    });
    it("finds the order column through the property-set alias and hides it when it is not in the view", () => {
        const snapshot = buildSnapshot(fakeDataset({ columns: viewColumns, rows: [] }));
        expect(snapshot.orderColumn).toBe("nl_order");
        expect(snapshot.columns.map((c) => c.name)).toEqual(["nl_name", "nl_code"]);
        expect(snapshot.columns.some((c) => c.isOrder)).toBe(false);
        expect(snapshot.columns[1].width).toBe(400); // clamped
        expect(snapshot.columns[0].isPrimary).toBe(true);
    });

    it("keeps the related record of lookup cells, but not of party lists", () => {
        const contact = { id: { guid: "c-1" }, etn: "contact", name: "Miguel Costa" };
        const columns = [
            column("nl_name", { isPrimary: true, order: 0 }),
            column("nl_contact", { order: 1, dataType: "Lookup.Simple" }),
            column("ownerid", { order: 2, dataType: "Lookup.Owner" }),
            column("to", { order: 3, dataType: "Lookup.PartyList" }),
        ];
        const snapshot = buildSnapshot(
            fakeDataset({
                columns,
                rows: [{ id: "1", values: { nl_name: "A", nl_contact: contact, ownerid: { id: "u-1", entityType: "systemuser", name: "André" }, to: [contact] } }],
            })
        );
        expect(snapshot.columns.map((c) => c.isLookup)).toEqual([false, true, true, false]);
        expect(snapshot.rows[0].cells.nl_contact).toBe("Miguel Costa");
        expect(snapshot.rows[0].lookups).toEqual({
            nl_contact: { id: { guid: "c-1" }, etn: "contact", name: "Miguel Costa" },
            ownerid: { id: { guid: "u-1" }, etn: "systemuser", name: "André" },
        });
    });

    it("ignores empty or incomplete lookup values", () => {
        expect(toEntityReference(null)).toBeNull();
        expect(toEntityReference({ id: { guid: "x" } })).toBeNull();
        expect(toEntityReference({ etn: "contact" })).toBeNull();
    });

    it("keeps the order column at its place in the view", () => {
        const columns = [
            column("nl_name", { isPrimary: true, order: 0 }),
            column("nl_order", { alias: "orderColumn", order: 1, visualSizeFactor: 90 }),
            column("nl_code", { order: 2 }),
        ];
        const snapshot = buildSnapshot(fakeDataset({ columns, rows: [] }));
        expect(snapshot.columns.map((c) => c.name)).toEqual(["nl_name", "nl_order", "nl_code"]);
        expect(snapshot.columns[1]).toMatchObject({ isOrder: true, width: 90 });
    });

    it("shows the order column once when the view lists it next to the property-set column", () => {
        const columns = [
            column("nl_order", { order: 0, displayName: "Order" }),
            column("nl_name", { isPrimary: true, order: 1 }),
            column("nl_order", { alias: "orderColumn", order: -1, displayName: "Order" }),
        ];
        const snapshot = buildSnapshot(fakeDataset({ columns, rows: [] }));
        expect(snapshot.columns.map((c) => [c.name, c.isOrder])).toEqual([
            ["nl_order", true],
            ["nl_name", false],
        ]);
    });

    it("sorts rows by stored position with empty positions last", () => {
        const snapshot = buildSnapshot(
            fakeDataset({
                columns: viewColumns,
                rows: [
                    { id: "1", values: { nl_name: "Empty", nl_order: null } },
                    { id: "2", values: { nl_name: "Second", nl_order: 2 } },
                    { id: "3", values: { nl_name: "First", nl_order: 1 } },
                ],
            })
        );
        expect(snapshot.rows.map((r) => r.cells.nl_name)).toEqual(["First", "Second", "Empty"]);
        expect(snapshot.rows.map((r) => r.position)).toEqual([1, 2, null]);
        expect(snapshot.signature).toBe("3:1|2:2|1:");
    });

    it("reports a missing order column when the property-set is not mapped", () => {
        const snapshot = buildSnapshot(fakeDataset({ columns: [column("nl_name")], rows: [] }));
        expect(snapshot.orderColumn).toBeNull();
    });

    it("detects an extra filter applied by the host", () => {
        const snapshot = buildSnapshot(fakeDataset({ columns: viewColumns, rows: [], filter: { conditions: [{}] } }));
        expect(snapshot.hasExtraFilter).toBe(true);
        expect(buildSnapshot(fakeDataset({ columns: viewColumns, rows: [], filter: { conditions: [] } })).hasExtraFilter).toBe(false);
    });
});

describe("getReorderBlock", () => {
    it.each([250, 251])("enforces the limit for %i fully loaded rows", (count) => {
        const snapshot = buildSnapshot(fakeDataset({
            columns: viewColumns,
            rows: Array.from({ length: count }, (_, i) => ({ id: String(i), values: { nl_order: i + 1 } })),
        }));
        expect(getReorderBlock(snapshot, false)).toBe(count > 250 ? "tooManyRows" : null);
    });

    it("blocks unknown filters without treating them as a known filter", () => {
        const snapshot = buildSnapshot(fakeDataset({ columns: viewColumns, rows: [
            { id: "a", values: { nl_order: 1 } }, { id: "b", values: { nl_order: 2 } },
        ] }));
        expect(getReorderBlock({ ...snapshot, hasExtraFilter: null }, false)).toBe("filterUnknown");
        expect(getReorderBlock({ ...snapshot, hasExtraFilter: true }, false)).toBe("filtered");
    });
    const rows = [
        { id: "a", values: { nl_order: 1 } },
        { id: "b", values: { nl_order: 2 } },
    ];
    const snap = (paging?: Partial<GridSnapshot["paging"]>, extra: Partial<GridSnapshot> = {}): GridSnapshot => ({
        ...buildSnapshot(fakeDataset({ columns: viewColumns, rows, paging })),
        ...extra,
    });

    it("allows reordering when every record is loaded", () => {
        expect(getReorderBlock(snap(), false)).toBeNull();
    });

    it("blocks when there are more pages", () => {
        expect(getReorderBlock(snap({ hasNextPage: true }), false)).toBe("partialData");
        expect(getReorderBlock(snap({ hasPreviousPage: true }), false)).toBe("partialData");
    });

    it("blocks when the server reports more records than are loaded", () => {
        expect(getReorderBlock(snap({ totalResultCount: MAX_PAGE_SIZE + 1 }), false)).toBe("partialData");
    });

    it("accepts an unknown total (-1) when there is no next page", () => {
        expect(getReorderBlock(snap({ totalResultCount: -1 }), false)).toBeNull();
    });

    it("blocks incomplete records even with an unknown total and recovers when they arrive", () => {
        const dataset = fakeDataset({ columns: viewColumns, rows, paging: { totalResultCount: -1 } });
        dataset.sortedRecordIds.push("missing");
        const incomplete = buildSnapshot(dataset);
        expect(incomplete.rows).toHaveLength(2);
        expect(getReorderBlock(incomplete, false)).toBe("partialData");
        expect(canNormalize(incomplete, false)).toBe(false);
        dataset.sortedRecordIds.pop();
        const complete = buildSnapshot(dataset);
        expect(getReorderBlock(complete, false)).toBeNull();
        expect(reorderContextKey(incomplete, false)).not.toBe(reorderContextKey(complete, false));
    });

    it("does not allow single-row normalization when another record is missing", () => {
        const dataset = fakeDataset({ columns: viewColumns, rows: [rows[0]], paging: { totalResultCount: -1 } });
        dataset.sortedRecordIds.push("missing");
        const snapshot = buildSnapshot(dataset);
        expect(getReorderBlock(snapshot, false)).toBe("partialData");
        expect(canNormalize(snapshot, false)).toBe(false);
    });

    it("blocks while loading, when read-only, filtered, unconfigured or with fewer than two rows", () => {
        expect(getReorderBlock(snap({}, { loading: true }), false)).toBe("loading");
        expect(getReorderBlock(snap(), true)).toBe("readOnly");
        expect(getReorderBlock(snap({}, { hasExtraFilter: true }), false)).toBe("filtered");
        expect(getReorderBlock(snap({}, { orderColumn: null }), false)).toBe("missingOrderColumn");
        expect(getReorderBlock(snap({ totalResultCount: 1 }, { rows: snap().rows.slice(0, 1) }), false)).toBe("tooFewRows");
    });
});

describe("formatString", () => {
    it("replaces numbered placeholders and leaves unknown ones", () => {
        expect(formatString("{0} of {1} ({2})", [1, 3])).toBe("1 of 3 ({2})");
    });
});
