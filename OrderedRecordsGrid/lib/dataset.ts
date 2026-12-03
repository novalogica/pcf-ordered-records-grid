/**
 * Turns the PCF dataset into a plain, immutable snapshot for the UI, and
 * decides whether reordering is safe. No React here.
 */
import { OrderItem, sortItems } from "./ordering";
import { parsePosition } from "./save";

type DataSet = ComponentFramework.PropertyTypes.DataSet;
type EntityReference = ComponentFramework.EntityReference;

/** Name of the property-set in the manifest; the dataset column carries it as alias. */
export const ORDER_PROPERTY_SET = "orderColumn";

/** Largest sequence the control loads in one page (see the limitations in the README). */
export const MAX_PAGE_SIZE = 250;

const MIN_COLUMN_WIDTH = 80;
const MAX_COLUMN_WIDTH = 400;
const DEFAULT_COLUMN_WIDTH = 150;

export interface GridColumn {
    name: string;
    displayName: string;
    width: number;
    isPrimary: boolean;
    /** The column mapped to the property-set: shows the stored position. */
    isOrder: boolean;
    /** Lookup column (Lookup.Simple, Owner, Customer, Regarding): its value opens the related record. */
    isLookup: boolean;
}

export interface GridRow extends OrderItem {
    reference: EntityReference;
    cells: Record<string, string>;
    /** Related record of each lookup cell that has a value, by column name. */
    lookups: Record<string, EntityReference>;
}

export interface GridSnapshot {
    entityType: string;
    title: string;
    /** Logical name of the column mapped to the property-set, when found. */
    orderColumn: string | null;
    /** Visible columns in view order, including the order column (see buildSnapshot). */
    columns: GridColumn[];
    /** Rows in display order (see sortItems). */
    rows: GridRow[];
    /** Some IDs supplied by the host do not yet have a record object. */
    hasMissingRecords: boolean;
    loading: boolean;
    loadError: string | null;
    paging: { hasNextPage: boolean; hasPreviousPage: boolean; totalResultCount: number; pageSize: number };
    /** null means the host's filter state could not be inspected. */
    hasExtraFilter: boolean | null;
    /** Record ids currently selected in the host (dataset.getSelectedRecordIds). */
    selectedIds: string[];
    /** IDs and stored positions in display order; invalidates obsolete plans. */
    signature: string;
    /** Host data delivery counter; selection/layout renders do not complete a refresh. */
    dataRevision: number;
}

export function findOrderColumn(dataset: Pick<DataSet, "columns">): string | null {
    const column = dataset.columns.find((c) => c.alias === ORDER_PROPERTY_SET);
    return column ? column.name : null;
}

export function buildSnapshot(dataset: DataSet, dataRevision = 0): GridSnapshot {
    const orderColumn = findOrderColumn(dataset);
    const columns = buildColumns(dataset, orderColumn);

    const rows: GridRow[] = sortItems(
        dataset.sortedRecordIds
            .filter((id) => !!dataset.records[id])
            .map((id, sourceIndex) => {
                const record = dataset.records[id];
                const cells: Record<string, string> = {};
                const lookups: Record<string, EntityReference> = {};
                for (const column of columns) {
                    cells[column.name] = record.getFormattedValue(column.name) ?? "";
                    if (column.isLookup) {
                        const reference = toEntityReference(record.getValue(column.name));
                        if (reference) lookups[column.name] = reference;
                    }
                }
                return {
                    id: record.getRecordId(),
                    position: orderColumn ? parsePosition(record.getValue(orderColumn)) : null,
                    sourceIndex,
                    reference: record.getNamedReference(),
                    cells,
                    lookups,
                };
            })
    );

    const hasExtraFilter = detectExtraFilter(dataset);

    return {
        entityType: dataset.getTargetEntityType(),
        title: safeTitle(dataset),
        orderColumn,
        columns,
        rows,
        hasMissingRecords: rows.length !== dataset.sortedRecordIds.length,
        loading: dataset.loading,
        loadError: dataset.error ? dataset.errorMessage || "" : null,
        paging: {
            hasNextPage: !!dataset.paging?.hasNextPage,
            hasPreviousPage: !!dataset.paging?.hasPreviousPage,
            totalResultCount: dataset.paging?.totalResultCount ?? -1,
            pageSize: dataset.paging?.pageSize ?? 0,
        },
        hasExtraFilter,
        selectedIds: safeSelection(dataset),
        signature: rows.map((r) => `${r.id}:${r.position ?? ""}`).join("|"),
        dataRevision,
    };
}

export type ReorderBlock =
    | "loading"
    | "loadError"
    | "missingOrderColumn"
    | "readOnly"
    | "partialData"
    | "filtered"
    | "filterUnknown"
    | "tooManyRows"
    | "tooFewRows";

/**
 * Reordering is only safe when the whole sequence is loaded. When it is not,
 * the grid stays readable but drag-and-drop, the move buttons and
 * "Normalize order" are disabled and the reason is shown.
 */
export function getReorderBlock(snapshot: GridSnapshot, isControlDisabled: boolean): ReorderBlock | null {
    if (snapshot.loading) return "loading";
    if (snapshot.loadError !== null) return "loadError";
    if (!snapshot.orderColumn) return "missingOrderColumn";
    if (isControlDisabled) return "readOnly";
    if (snapshot.rows.length > MAX_PAGE_SIZE) return "tooManyRows";
    const { hasNextPage, hasPreviousPage, totalResultCount } = snapshot.paging;
    if (snapshot.hasMissingRecords || hasNextPage || hasPreviousPage) return "partialData";
    if (totalResultCount >= 0 && totalResultCount > snapshot.rows.length) return "partialData";
    if (snapshot.hasExtraFilter === null) return "filterUnknown";
    if (snapshot.hasExtraFilter) return "filtered";
    if (snapshot.rows.length < 2) return "tooFewRows";
    return null;
}

/** A single record cannot move, but its stored position can be normalized. */
export function canNormalize(snapshot: GridSnapshot, isControlDisabled: boolean): boolean {
    const block = getReorderBlock(snapshot, isControlDisabled);
    return block === null || (block === "tooFewRows" && snapshot.rows.length === 1);
}

/** Invalidates gestures/plans when the sequence or its eligibility changes. */
export function reorderContextKey(snapshot: GridSnapshot, isControlDisabled: boolean): string {
    return JSON.stringify([
        snapshot.entityType, snapshot.orderColumn, snapshot.signature, snapshot.dataRevision,
        snapshot.loading, snapshot.loadError, snapshot.hasMissingRecords, snapshot.hasExtraFilter, snapshot.paging,
        isControlDisabled,
    ]);
}

/**
 * View columns in view order. The order column is shown only when the view
 * includes it, at its place in the view. When the view leaves it out, the
 * platform still adds it to the dataset (order -1) so positions can be read
 * and saved, but it is not displayed.
 */
function buildColumns(dataset: DataSet, orderColumn: string | null): GridColumn[] {
    const inView = (c: DataSet["columns"][number]) => {
        const addedOutsideView = c.order < 0;
        return !c.isHidden && !addedOutsideView;
    };
    const isOrderColumn = (c: DataSet["columns"][number]) => c.alias === ORDER_PROPERTY_SET || (orderColumn !== null && c.name === orderColumn);

    const columns = dataset.columns
        .filter((c) => inView(c) && !isOrderColumn(c))
        .map((c) => ({ column: c, isOrder: false, order: c.order ?? 0 }));

    // The same attribute can come twice (property-set + view column); show it once.
    const placed = orderColumn !== null ? dataset.columns.filter(isOrderColumn).find(inView) : undefined;
    if (placed) columns.push({ column: placed, isOrder: true, order: placed.order ?? 0 });

    return columns
        .sort((a, b) => a.order - b.order)
        .map(({ column: c, isOrder }) => ({
            name: c.name,
            displayName: isOrder ? c.displayName || "#" : c.displayName,
            width: clampWidth(c.visualSizeFactor),
            isPrimary: !isOrder && !!c.isPrimary,
            isOrder,
            // A party list holds several records, so it is shown as text only.
            isLookup: !isOrder && /^Lookup\./.test(c.dataType ?? "") && c.dataType !== "Lookup.PartyList",
        }));
}

/**
 * The dataset gives a lookup value as an entity reference; hosts differ a
 * little in the shape ({ id: { guid } } or { id: "guid" }, etn or entityType),
 * so read it defensively. Returns null for empty or unusable values.
 */
export function toEntityReference(value: unknown): EntityReference | null {
    const raw = (Array.isArray(value) ? value[0] : value) as
        | { id?: { guid?: string } | string; etn?: string; entityType?: string; name?: string }
        | null
        | undefined;
    if (!raw || typeof raw !== "object") return null;
    const guid = typeof raw.id === "string" ? raw.id : raw.id?.guid;
    const etn = raw.etn ?? raw.entityType;
    if (!guid || !etn) return null;
    return { id: { guid }, etn, name: raw.name ?? "" };
}

function clampWidth(visualSizeFactor: number): number {
    if (!Number.isFinite(visualSizeFactor) || visualSizeFactor <= 0) return DEFAULT_COLUMN_WIDTH;
    return Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(visualSizeFactor)));
}

/**
 * The control never sets a filter itself (quick find is disabled in the
 * manifest), so any filter exposed here means the host narrowed the list.
 */
function detectExtraFilter(dataset: DataSet): boolean | null {
    try {
        if (typeof dataset.filtering?.getFilter !== "function") return null;
        const filter = dataset.filtering.getFilter();
        return !!filter && ((filter.conditions?.length ?? 0) > 0 || (filter.filters?.length ?? 0) > 0);
    } catch {
        return null;
    }
}

function safeSelection(dataset: DataSet): string[] {
    try {
        return dataset.getSelectedRecordIds?.() ?? [];
    } catch {
        return [];
    }
}

function safeTitle(dataset: DataSet): string {
    try {
        return dataset.getTitle?.() ?? "";
    } catch {
        return "";
    }
}
