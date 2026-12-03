import * as React from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
    Button,
    Checkbox,
    MessageBar,
    MessageBarActions,
    MessageBarBody,
    MessageBarTitle,
    Spinner,
    mergeClasses,
    useId,
} from "@fluentui/react-components";
import { ArrowSortDownLines16Regular, Dismiss16Regular, Info16Regular } from "@fluentui/react-icons";
import { GridRow as GridRowData, GridSnapshot, MAX_PAGE_SIZE, ReorderBlock, canNormalize, getReorderBlock, reorderContextKey } from "../lib/dataset";
import { analyzeSequence } from "../lib/ordering";
import { Translate } from "../lib/strings";
import { getErrorMessage } from "../lib/save";
import { ReorderHost, rowLabelColumnName, useReorder } from "../hooks/useReorder";
import { useRowDrag } from "../hooks/useRowDrag";
import { GridRow } from "./GridRow";
import { LEAD_COLUMN_WIDTH, MOVE_COLUMN_WIDTH, useGridStyles } from "./styles";

export interface OrderedGridProps {
    snapshot: GridSnapshot;
    isControlDisabled: boolean;
    showMoveButtons: boolean;
    host: ReorderHost;
    t: Translate;
    onOpen: (row: GridRowData) => void | Promise<void>;
    onOpenLookup: (reference: ComponentFramework.EntityReference) => void | Promise<void>;
    /** Rows shown before the grid scrolls; null keeps the default maximum height. */
    maxVisibleRows: number | null;
}

export function OrderedGrid({
    snapshot,
    isControlDisabled,
    showMoveButtons,
    host,
    t,
    onOpen: openRecord,
    onOpenLookup: openLookup,
    maxVisibleRows,
}: OrderedGridProps) {
    const styles = useGridStyles();
    const instructionsId = useId();
    const scrollerRef = useRef<HTMLDivElement>(null);
    const tableRef = useRef<HTMLTableElement>(null);
    const [navigationError, setNavigationError] = useState<string | null>(null);
    const navigationAttempt = useRef(0);
    useEffect(() => () => { navigationAttempt.current++; }, []);
    const navigate = useCallback(async (open: () => void | Promise<void>) => {
        const attempt = ++navigationAttempt.current;
        setNavigationError(null);
        try {
            await open();
        } catch (error) {
            // An older request must not replace the result of a newer one,
            // or update an unmounted grid after navigating away.
            if (attempt !== navigationAttempt.current) return;
            const detail = getErrorMessage(error);
            setNavigationError(detail ? `${t("Error_Open")} ${t("Error_Details", detail)}` : t("Error_Open"));
        }
    }, [t]);
    const onOpen = useCallback((row: GridRowData) => { void navigate(() => openRecord(row)); }, [navigate, openRecord]);
    const onOpenLookup = useCallback((reference: ComponentFramework.EntityReference) => {
        void navigate(() => openLookup(reference));
    }, [navigate, openLookup]);

    const reorder = useReorder(snapshot, host, t, isControlDisabled);
    const block = getReorderBlock(snapshot, isControlDisabled);
    const canReorder = block === null;
    const labelColumn = rowLabelColumnName(snapshot);
    const health = useMemo(() => analyzeSequence(snapshot.rows), [snapshot.rows]);
    const rows = reorder.rows;

    // ---- Selection (kept in sync with the subgrid command bar) ----
    const [selected, setSelected] = useState<Set<string>>(() => new Set(snapshot.selectedIds));
    const hostSelectionKey = snapshot.selectedIds.join("|");
    useEffect(() => {
        setSelected(new Set(hostSelectionKey ? hostSelectionKey.split("|") : []));
    }, [hostSelectionKey]);
    // Drop ids that are no longer in the list (e.g. after Delete).
    useEffect(() => {
        const present = new Set(snapshot.rows.map((r) => r.id));
        setSelected((current) => {
            const next = new Set([...current].filter((id) => present.has(id)));
            return next.size === current.size ? current : next;
        });
    }, [snapshot.rows]);

    const updateSelection = useCallback(
        (next: Set<string>) => {
            setSelected(next);
            host.setSelectedRecordIds([...next]);
        },
        [host]
    );
    const toggleSelected = useCallback(
        (id: string) => {
            const next = new Set(selected);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            updateSelection(next);
        },
        [selected, updateSelection]
    );
    const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
    const someSelected = !allSelected && rows.some((r) => selected.has(r.id));

    // ---- Keyboard: roving focus between rows ----
    const [activeId, setActiveId] = useState<string | null>(null);
    const activeIndex = Math.max(0, rows.findIndex((r) => r.id === activeId));
    const focusAfterMove = useRef<string | null>(null);

    const focusRow = useCallback((id: string) => {
        setActiveId(id);
        scrollerRef.current?.querySelector<HTMLElement>(`tr[data-row-id="${escapeRowIdForSelector(id)}"]`)?.focus();
    }, []);

    const move = useCallback(
        (from: number, to: number) => {
            focusAfterMove.current = rows[from]?.id ?? null;
            void reorder.move(from, to);
        },
        [reorder.move, rows]
    );

    // Keep focus on the moved row after React reorders the DOM.
    useEffect(() => {
        const id = focusAfterMove.current;
        const scroller = scrollerRef.current;
        if (!id || !scroller) return;
        const active = document.activeElement;
        if (!active || active === document.body || scroller.contains(active)) focusRow(id);
    }, [rows, focusRow]);
    useEffect(() => {
        if (!reorder.busy) focusAfterMove.current = null;
    }, [reorder.busy]);

    const onRowKeyDown = useCallback(
        (index: number, event: React.KeyboardEvent<HTMLTableRowElement>) => {
            if (event.key === "Escape" && event.target !== event.currentTarget) {
                event.preventDefault();
                event.stopPropagation();
                focusRow(rows[index].id);
                return;
            }
            if (event.target !== event.currentTarget) return;
            const row = rows[index];
            const go = (target: number) => {
                event.preventDefault();
                const next = rows[Math.min(rows.length - 1, Math.max(0, target))];
                if (next) focusRow(next.id);
            };
            switch (event.key) {
                case "ArrowUp":
                case "ArrowDown": {
                    const delta = event.key === "ArrowUp" ? -1 : 1;
                    if (event.altKey) {
                        event.preventDefault();
                        const to = index + delta;
                        if (canReorder && to >= 0 && to < rows.length) move(index, to);
                    } else {
                        go(index + delta);
                    }
                    break;
                }
                case "Home":
                    go(0);
                    break;
                case "End":
                    go(rows.length - 1);
                    break;
                case " ":
                    event.preventDefault();
                    toggleSelected(row.id);
                    break;
                case "Enter":
                    event.preventDefault();
                    onOpen(row);
                    break;
            }
        },
        [canReorder, focusRow, move, onOpen, rows, toggleSelected]
    );

    const onRowClick = useCallback(
        (index: number, event: React.MouseEvent<HTMLTableRowElement>) => {
            // The second click of a double-click opens the record (onRowDoubleClick)
            // and must not undo the selection made by the first one.
            if (event.detail > 1) return;
            const id = rows[index].id;
            setActiveId(id);
            // Plain click selects only this row; Ctrl/Cmd+click toggles it.
            if (event.ctrlKey || event.metaKey) toggleSelected(id);
            else updateSelection(selected.size === 1 && selected.has(id) ? new Set() : new Set([id]));
        },
        [rows, selected, toggleSelected, updateSelection]
    );

    const onRowDoubleClick = useCallback(
        (index: number, event: React.MouseEvent<HTMLTableRowElement>) => {
            // Double-clicks on the handle, checkbox, arrows or name link keep their own behavior.
            if ((event.target as HTMLElement).closest("button, input, [data-no-row-open]")) return;
            onOpen(rows[index]);
        },
        [onOpen, rows]
    );

    const onRowFocus = useCallback((index: number) => setActiveId(rows[index]?.id ?? null), [rows]);

    const drag = useRowDrag(rows, reorderContextKey(snapshot, isControlDisabled), canReorder && !reorder.busy, move);

    // Show exactly maxVisibleRows rows (plus the header) and scroll for the rest.
    // Measured from the DOM so it stays exact whatever the row height.
    const [scrollerHeight, setScrollerHeight] = useState<number | null>(null);
    // snapshot.columns is a new array on every host render; re-measure only when the layout changes.
    const columnsKey = snapshot.columns.map((c) => `${c.name}:${c.width}`).join("|");
    useLayoutEffect(() => {
        const scroller = scrollerRef.current;
        const table = tableRef.current;
        const measure = () => {
            const last = maxVisibleRows && table ? table.tBodies[0]?.rows[maxVisibleRows - 1] : undefined;
            if (!scroller || !table || !last || rows.length <= (maxVisibleRows ?? 0)) {
                setScrollerHeight(null);
                return;
            }
            // Includes a horizontal scrollbar, when there is one.
            const scrollbar = scroller.offsetHeight - scroller.clientHeight;
            setScrollerHeight(last.offsetTop + last.offsetHeight + scrollbar);
        };
        measure();
        if (!scroller || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(measure);
        observer.observe(scroller);
        return () => observer.disconnect();
    }, [maxVisibleRows, rows.length, columnsKey]);
    const scrollerStyle: React.CSSProperties | undefined =
        maxVisibleRows === null ? undefined : { maxHeight: scrollerHeight === null ? "none" : scrollerHeight };

    // The ↑/↓ buttons get their own column at the end of the row.
    const showMoveColumn = canReorder && showMoveButtons;
    const minTableWidth =
        LEAD_COLUMN_WIDTH + (showMoveColumn ? MOVE_COLUMN_WIDTH : 0) + snapshot.columns.reduce((sum, c) => sum + c.width, 0);
    const title = snapshot.title || snapshot.entityType;
    const blockText = blockMessage(block, snapshot, t);
    const showHealth = canNormalize(snapshot, isControlDisabled) && !reorder.busy && !health.isNormalized;

    return (
        <div className={styles.root}>
            {navigationError !== null && (
                <MessageBar intent="error" politeness="assertive">
                    <MessageBarBody>{navigationError}</MessageBarBody>
                    <MessageBarActions containerAction={
                        <Button size="small" appearance="transparent" icon={<Dismiss16Regular />}
                            aria-label={t("Action_Dismiss")} onClick={() => setNavigationError(null)} />
                    } />
                </MessageBar>
            )}
            {reorder.message && (
                <MessageBar intent={reorder.message.intent} politeness={reorder.message.intent === "error" ? "assertive" : "polite"}>
                    <MessageBarBody>
                        {reorder.message.title && <MessageBarTitle>{reorder.message.title}</MessageBarTitle>}
                        {reorder.message.text}
                    </MessageBarBody>
                    <MessageBarActions
                        containerAction={reorder.phase === "blocked" ? undefined :
                            <Button
                                size="small"
                                appearance="transparent"
                                icon={<Dismiss16Regular />}
                                aria-label={t("Action_Dismiss")}
                                onClick={reorder.dismissMessage}
                            />
                        }
                    />
                </MessageBar>
            )}

            {blockText && (
                <MessageBar intent={block === "missingOrderColumn" ? "error" : "warning"}>
                    <MessageBarBody>
                        {block !== "readOnly" && <MessageBarTitle>{t("Block_Title")}</MessageBarTitle>}
                        {blockText}
                    </MessageBarBody>
                </MessageBar>
            )}

            {snapshot.loadError !== null && (
                <MessageBar intent="error">
                    <MessageBarBody>
                        <MessageBarTitle>{t("Error_LoadTitle")}</MessageBarTitle>
                        {snapshot.loadError}
                    </MessageBarBody>
                </MessageBar>
            )}

            <span id={instructionsId} className={styles.visuallyHidden}>
                {t("Grid_NavigationInstructions")} {" "}
                {canReorder ? t("Grid_Instructions") : ""}
            </span>
            <span className={styles.visuallyHidden} aria-live="polite">
                {reorder.announcement}
            </span>

            <div ref={scrollerRef} className={styles.scroller} style={scrollerStyle} onDragOver={drag.onScrollerDragOver} onDrop={drag.onDrop}>
                {snapshot.loading && snapshot.rows.length === 0 ? (
                    <div className={styles.state}>
                        <Spinner size="tiny" label={t("Loading")} />
                    </div>
                ) : rows.length === 0 ? (
                    <div className={styles.state}>{t("Empty")}</div>
                ) : (
                    <table
                        ref={tableRef}
                        className={styles.table}
                        role="grid"
                        aria-multiselectable="true"
                        aria-label={t("Grid_Label", title)}
                        aria-describedby={instructionsId}
                        aria-busy={reorder.busy || snapshot.loading}
                        style={{ minWidth: minTableWidth }}
                    >
                        <colgroup>
                            <col style={{ width: LEAD_COLUMN_WIDTH }} />
                            {snapshot.columns.map((c) => (
                                <col key={c.name} style={{ width: c.width }} />
                            ))}
                            {showMoveColumn && <col style={{ width: MOVE_COLUMN_WIDTH }} />}
                        </colgroup>
                        <thead>
                            <tr>
                                <th scope="col" className={mergeClasses(styles.th, styles.thLead)}>
                                    <div className={mergeClasses(styles.headerCell, styles.leadCell)}>
                                        <span className={mergeClasses(styles.handle, styles.handleHidden)} aria-hidden="true" />
                                        <Checkbox
                                            checked={allSelected ? true : someSelected ? "mixed" : false}
                                            onChange={() => updateSelection(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                                            input={{ "aria-label": t("Select_All") }}
                                        />
                                    </div>
                                </th>
                                {snapshot.columns.map((c) => (
                                    <th key={c.name} scope="col" className={styles.th} title={c.displayName}>
                                        <div className={styles.headerCell}>
                                            <span className={styles.headerText}>{c.displayName}</span>
                                        </div>
                                    </th>
                                ))}
                                {showMoveColumn && <th scope="col" className={mergeClasses(styles.th, styles.thMove)} aria-label={t("Column_Move")} />}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row, index) => (
                                <GridRow
                                    key={row.id}
                                    row={row}
                                    index={index}
                                    total={rows.length}
                                    columns={snapshot.columns}
                                    labelColumn={labelColumn}
                                    position={reorder.displayPosition(row)}
                                    canReorder={canReorder}
                                    busy={reorder.busy}
                                    showMoveButtons={showMoveButtons}
                                    isSelected={selected.has(row.id)}
                                    isActive={index === activeIndex}
                                    isDragging={drag.draggingIndex === index}
                                    dropIndicator={drag.indicatorFor(index)}
                                    t={t}
                                    onMove={move}
                                    onOpen={onOpen}
                                    onOpenLookup={onOpenLookup}
                                    onToggleSelected={toggleSelected}
                                    onRowClick={onRowClick}
                                    onRowDoubleClick={onRowDoubleClick}
                                    onRowKeyDown={onRowKeyDown}
                                    onRowFocus={onRowFocus}
                                    onRowDragStart={drag.onRowDragStart}
                                    onRowDragOver={drag.onRowDragOver}
                                    onDrop={drag.onDrop}
                                    onDragEnd={drag.onDragEnd}
                                />
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            {(rows.length > 0 || showHealth) && (
                <div className={styles.footer}>
                    <span>{t("Footer_Count", rows.length)}</span>
                    {selected.size > 0 && <span>{t("Footer_Selected", selected.size)}</span>}
                    {showHealth && (
                        <span className={styles.health}>
                            <span className={styles.healthIcon} aria-hidden="true">
                                <Info16Regular />
                            </span>
                            <span>
                                {health.emptyCount > 0 || health.duplicateCount > 0
                                    ? t("Health_Irregular")
                                    : t("Health_Gaps", snapshot.rows.length)}
                            </span>
                            <Button
                                className={styles.healthAction}
                                size="small"
                                appearance="primary"
                                icon={<ArrowSortDownLines16Regular />}
                                onClick={() => void reorder.normalize()}
                            >
                                {t("Action_Normalize")}
                            </Button>
                        </span>
                    )}
                </div>
            )}
        </div>
    );
}

function blockMessage(block: ReorderBlock | null, snapshot: GridSnapshot, t: Translate): string | null {
    switch (block) {
        case "missingOrderColumn":
            return t("Block_missingOrderColumn");
        case "readOnly":
            return t("Block_readOnly");
        case "filtered":
            return t("Block_filtered");
        case "filterUnknown":
            return t("Block_filterUnknown");
        case "tooManyRows":
            return t("Block_tooManyRows", snapshot.rows.length, MAX_PAGE_SIZE);
        case "partialData": {
            const total = snapshot.paging.totalResultCount;
            return total >= 0
                ? t("Block_partialData", snapshot.rows.length, total, MAX_PAGE_SIZE)
                : t("Block_partialDataUnknown", snapshot.rows.length, MAX_PAGE_SIZE);
        }
        default:
            return null;
    }
}

function escapeRowIdForSelector(value: string): string {
    return value.replace(/["\\]/g, "\\$&");
}
