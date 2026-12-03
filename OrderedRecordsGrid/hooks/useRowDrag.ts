import * as React from "react";
import { useCallback, useEffect, useRef, useState } from "react";

export type DropIndicator = "before" | "after" | null;

interface DragState {
    id: string;
    contextKey: string;
    from: number;
    /** Insertion gap 0..n: the dragged row would land before row `gap`. */
    gap: number | null;
}

const AUTO_SCROLL_EDGE = 40;
const AUTO_SCROLL_STEP = 12;

/**
 * Native HTML5 drag-and-drop started from the row's ⋮⋮ handle (the rest of the
 * row stays clickable); rows are drop targets and the insertion point is shown
 * as a line between rows.
 */
export function useRowDrag(rows: readonly { id: string }[], contextKey: string, enabled: boolean, onMove: (from: number, to: number) => void) {
    const rowCount = rows.length;
    const [drag, setDrag] = useState<DragState | null>(null);
    const dragRef = useRef<DragState | null>(null);

    const update = (next: DragState | null) => {
        dragRef.current = next;
        setDrag(next);
    };

    useEffect(() => {
        if (!enabled || dragRef.current?.contextKey !== contextKey) update(null);
    }, [enabled, contextKey]);

    const onRowDragStart = useCallback(
        (index: number, event: React.DragEvent<HTMLElement>) => {
            if (!enabled || !rows[index]) {
                event.preventDefault();
                return;
            }
            event.dataTransfer.effectAllowed = "move";
            // Firefox only starts a drag when some data is set.
            event.dataTransfer.setData("text/plain", String(index));
            // Drag the picture of the whole row, not just the handle.
            const row = event.currentTarget.closest("tr");
            if (row && typeof event.dataTransfer.setDragImage === "function") {
                const rect = row.getBoundingClientRect();
                event.dataTransfer.setDragImage(row, event.clientX - rect.left, event.clientY - rect.top);
            }
            update({ id: rows[index].id, contextKey, from: index, gap: null });
        },
        [enabled, rows, contextKey]
    );

    const onRowDragOver = useCallback((index: number, event: React.DragEvent<HTMLTableRowElement>) => {
        const current = dragRef.current;
        if (!current) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        const rect = event.currentTarget.getBoundingClientRect();
        const gap = event.clientY < rect.top + rect.height / 2 ? index : index + 1;
        if (gap !== current.gap) update({ ...current, gap });
    }, []);

    const onDrop = useCallback(
        (event: React.DragEvent<HTMLElement>) => {
            const current = dragRef.current;
            if (!current) return;
            event.preventDefault();
            update(null);
            if (!enabled || current.contextKey !== contextKey || current.gap === null) return;
            const from = rows.findIndex((row) => row.id === current.id);
            if (from < 0 || from !== current.from) return;
            const to = current.gap > from ? current.gap - 1 : current.gap;
            if (to >= 0 && to < rows.length && to !== from) onMove(from, to);
        },
        [onMove, enabled, contextKey, rows]
    );

    const onDragEnd = useCallback(() => update(null), []);

    /** Scrolls the grid's own scroll container while dragging near its edges. */
    const onScrollerDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
        if (!dragRef.current) return;
        const el = event.currentTarget;
        const rect = el.getBoundingClientRect();
        if (event.clientY < rect.top + AUTO_SCROLL_EDGE) el.scrollTop -= AUTO_SCROLL_STEP;
        else if (event.clientY > rect.bottom - AUTO_SCROLL_EDGE) el.scrollTop += AUTO_SCROLL_STEP;
    }, []);

    /** Indicator for a row, hidden when dropping would not change anything. */
    const indicatorFor = (index: number): DropIndicator => {
        if (!drag || drag.gap === null || drag.gap === drag.from || drag.gap === drag.from + 1) return null;
        if (drag.gap === index) return "before";
        if (drag.gap === rowCount && index === rowCount - 1) return "after";
        return null;
    };

    return {
        draggingIndex: drag?.from ?? null,
        indicatorFor,
        onRowDragStart,
        onRowDragOver,
        onDrop,
        onDragEnd,
        onScrollerDragOver,
    };
}
