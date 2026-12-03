import * as React from "react";
import { memo } from "react";
import { Button, Checkbox, Link, mergeClasses } from "@fluentui/react-components";
import { ArrowDown16Regular, ArrowUp16Regular, ReOrderDotsVertical16Regular } from "@fluentui/react-icons";
import { GridColumn, GridRow as GridRowData } from "../lib/dataset";
import { Translate } from "../lib/strings";
import { DropIndicator } from "../hooks/useRowDrag";
import { useGridStyles } from "./styles";

interface IProps {
    row: GridRowData;
    index: number;
    total: number;
    columns: GridColumn[];
    labelColumn: string;
    /** Position shown in the order column (the value being saved while pending). */
    position: number | null;
    /** Reordering is allowed for this list (not blocked). */
    canReorder: boolean;
    /** A save/refresh cycle is running: reordering is paused. */
    busy: boolean;
    showMoveButtons: boolean;
    isSelected: boolean;
    /** Roving tab stop: only the active row is in the tab order. */
    isActive: boolean;
    isDragging: boolean;
    dropIndicator: DropIndicator;
    t: Translate;
    onMove: (from: number, to: number) => void;
    onOpen: (row: GridRowData) => void;
    onOpenLookup: (reference: ComponentFramework.EntityReference) => void;
    onToggleSelected: (id: string) => void;
    onRowClick: (index: number, event: React.MouseEvent<HTMLTableRowElement>) => void;
    onRowDoubleClick: (index: number, event: React.MouseEvent<HTMLTableRowElement>) => void;
    onRowKeyDown: (index: number, event: React.KeyboardEvent<HTMLTableRowElement>) => void;
    onRowFocus: (index: number) => void;
    onRowDragStart: (index: number, event: React.DragEvent<HTMLElement>) => void;
    onRowDragOver: (index: number, event: React.DragEvent<HTMLTableRowElement>) => void;
    onDrop: (event: React.DragEvent<HTMLElement>) => void;
    onDragEnd: () => void;
}

const stop = (event: React.SyntheticEvent) => event.stopPropagation();

export const GridRow = memo(function GridRow({
    row,
    index,
    total,
    columns,
    labelColumn,
    position,
    canReorder,
    busy,
    showMoveButtons,
    isSelected,
    isActive,
    isDragging,
    dropIndicator,
    t,
    onMove,
    onOpen,
    onOpenLookup,
    onToggleSelected,
    onRowClick,
    onRowDoubleClick,
    onRowKeyDown,
    onRowFocus,
    onRowDragStart,
    onRowDragOver,
    onDrop,
    onDragEnd,
}: IProps) {
    const styles = useGridStyles();
    const name = row.cells[labelColumn] || t("Row_NoName");
    const canDrag = canReorder && !busy;
    const tdClass = mergeClasses(
        styles.td,
        dropIndicator === "before" && styles.dropBefore,
        dropIndicator === "after" && styles.dropAfter
    );

    // Arrow buttons are for the mouse; keyboard users move rows with Alt+Arrow
    // on the focused row, so the buttons stay out of the tab order.
    const moveButton = (direction: "up" | "down") => {
        const atEdge = direction === "up" ? index === 0 : index === total - 1;
        const label = t(direction === "up" ? "Action_MoveUp" : "Action_MoveDown", name);
        return (
            <Button
                className={styles.moveButton}
                size="small"
                appearance="subtle"
                icon={direction === "up" ? <ArrowUp16Regular /> : <ArrowDown16Regular />}
                aria-label={label}
                title={label}
                tabIndex={-1}
                disabled={atEdge || busy}
                draggable={false}
                onMouseDown={stop}
                onClick={(event) => {
                    event.stopPropagation();
                    onMove(index, direction === "up" ? index - 1 : index + 1);
                }}
            />
        );
    };

    return (
        <tr
            className={mergeClasses(
                styles.row,
                canReorder && busy && styles.rowBusy,
                isSelected && styles.rowSelected,
                isDragging && styles.rowDragging
            )}
            data-row-id={row.id}
            tabIndex={isActive ? 0 : -1}
            aria-selected={isSelected}
            aria-label={t("Row_Label", name, index + 1, total)}
            onClick={(event) => onRowClick(index, event)}
            onDoubleClick={(event) => onRowDoubleClick(index, event)}
            onKeyDown={(event) => onRowKeyDown(index, event)}
            onFocus={() => onRowFocus(index)}
            onDragOver={(event) => onRowDragOver(index, event)}
            onDrop={onDrop}
            onDragEnd={onDragEnd}
        >
            <td className={mergeClasses(tdClass, styles.tdLead)} data-no-row-open="">
                <div className={styles.leadCell}>
                    {/* Only the handle starts a drag; the rest of the row stays clickable. */}
                    <span
                        className={mergeClasses(styles.handle, canDrag && styles.handleDraggable, !canReorder && styles.handleHidden)}
                        title={canReorder ? t("Action_DragHandle") : undefined}
                        aria-hidden="true"
                        draggable={canDrag}
                        onClick={stop}
                        onDragStart={(event) => onRowDragStart(index, event)}
                    >
                        <ReOrderDotsVertical16Regular />
                    </span>
                    <Checkbox
                        checked={isSelected}
                        onClick={stop}
                        onChange={() => onToggleSelected(row.id)}
                        input={{ tabIndex: -1, "aria-label": t("Select_Row", name) }}
                    />
                </div>
            </td>
            {columns.map((column) => {
                if (column.isOrder) {
                    return (
                        <td key={column.name} className={mergeClasses(tdClass, styles.tdOrder)}>
                            <span
                                className={mergeClasses(styles.position, position === null && styles.positionEmpty)}
                                title={position === null ? t("Position_Empty") : undefined}
                            >
                                {position === null ? "–" : position}
                            </span>
                        </td>
                    );
                }
                const value = row.cells[column.name] ?? "";
                const lookup = row.lookups[column.name];
                return (
                    <td key={column.name} className={tdClass} title={value || undefined}>
                        {column.isPrimary ? (
                            <Link
                                as="button"
                                className={styles.cellLink}
                                tabIndex={-1}
                                draggable={false}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onOpen(row);
                                }}
                            >
                                {value || t("Row_NoName")}
                            </Link>
                        ) : lookup ? (
                            <Link
                                as="button"
                                className={styles.cellLink}
                                tabIndex={isActive ? 0 : -1}
                                aria-label={`${column.displayName}: ${value || lookup.name}`}
                                draggable={false}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onOpenLookup(lookup);
                                }}
                            >
                                {value || lookup.name}
                            </Link>
                        ) : (
                            value
                        )}
                    </td>
                );
            })}
            {canReorder && showMoveButtons && (
                <td className={mergeClasses(tdClass, styles.tdMove)} data-no-row-open="">
                    <div className={styles.moveCell}>
                        {moveButton("up")}
                        {moveButton("down")}
                    </div>
                </td>
            )}
        </tr>
    );
});
