/**
 * Pure ordering logic: display order, move planning and normalization.
 * No PCF or React dependencies, so it is fully unit-testable.
 */

export interface OrderItem {
    id: string;
    /** Stored position; null when the column is empty. */
    position: number | null;
    /** Index in the order returned by the view; used as the stable tie-breaker. */
    sourceIndex: number;
}

export interface PositionUpdate {
    id: string;
    from: number | null;
    to: number;
}

export type MoveStrategy = "none" | "slots" | "renumber";

export interface MovePlan {
    strategy: MoveStrategy;
    /** Record ids in the new display order. */
    order: string[];
    /** Only the records whose stored position actually changes. */
    updates: PositionUpdate[];
    /**
     * True when records the user did not move (outside the moved range) also
     * need a new position. The UI asks for confirmation in that case.
     */
    touchesOutsideRange: boolean;
}

export interface SequenceHealth {
    emptyCount: number;
    duplicateCount: number;
    /** Positions are exactly 1..n in display order. */
    isNormalized: boolean;
}

/**
 * Display order: position ascending, empty positions last, ties broken by the
 * view's own order (sourceIndex) and finally by id. The result is stable for
 * the same data regardless of the order the items are passed in.
 */
export function sortItems<T extends OrderItem>(items: readonly T[]): T[] {
    return [...items].sort((a, b) => {
        if (a.position !== b.position) {
            if (a.position === null) return 1;
            if (b.position === null) return -1;
            return a.position - b.position;
        }
        if (a.sourceIndex !== b.sourceIndex) return a.sourceIndex - b.sourceIndex;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
}

export function analyzeSequence(sorted: readonly OrderItem[]): SequenceHealth {
    let emptyCount = 0;
    let duplicateCount = 0;
    const seen = new Set<number>();
    let isNormalized = true;

    sorted.forEach((item, index) => {
        if (item.position === null) {
            emptyCount++;
        } else if (seen.has(item.position)) {
            duplicateCount++;
        } else {
            seen.add(item.position);
        }
        if (item.position !== index + 1) isNormalized = false;
    });

    return { emptyCount, duplicateCount, isNormalized };
}

export function arrayMove<T>(items: readonly T[], from: number, to: number): T[] {
    const result = [...items];
    const [moved] = result.splice(from, 1);
    result.splice(to, 0, moved);
    return result;
}

/**
 * Plans moving the item at `from` to `to` (indexes in the sorted list).
 *
 * Strategy, in order of preference:
 * 1. "slots"   - the moved range and its neighbours already have distinct,
 *                increasing positions: the existing position values of the
 *                range are reassigned in the new order. Only records inside the
 *                moved range change, and existing gaps (10, 20, 30) are kept.
 * 2. "renumber" - otherwise (empty or repeated positions around the move),
 *                every record gets 1..n in the new order; only records whose
 *                value differs are written.
 */
export function planMove(sorted: readonly OrderItem[], from: number, to: number): MovePlan {
    const n = sorted.length;
    if (from === to || from < 0 || to < 0 || from >= n || to >= n) {
        return { strategy: "none", order: sorted.map((i) => i.id), updates: [], touchesOutsideRange: false };
    }

    const reordered = arrayMove(sorted, from, to);
    const order = reordered.map((i) => i.id);
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);

    if (canReuseSlots(sorted, lo, hi)) {
        const updates: PositionUpdate[] = [];
        for (let index = lo; index <= hi; index++) {
            const target = sorted[index].position as number;
            const item = reordered[index];
            if (item.position !== target) updates.push({ id: item.id, from: item.position, to: target });
        }
        return { strategy: "slots", order, updates, touchesOutsideRange: false };
    }

    const updates = renumber(reordered);
    const inRange = new Set(reordered.slice(lo, hi + 1).map((i) => i.id));
    return {
        strategy: "renumber",
        order,
        updates,
        touchesOutsideRange: updates.some((u) => !inRange.has(u.id)),
    };
}

/** Plans the "Normalize order" action: 1..n in the current display order. */
export function planNormalize(sorted: readonly OrderItem[]): PositionUpdate[] {
    return renumber(sorted);
}

function renumber(ordered: readonly OrderItem[]): PositionUpdate[] {
    const updates: PositionUpdate[] = [];
    ordered.forEach((item, index) => {
        const target = index + 1;
        if (item.position !== target) updates.push({ id: item.id, from: item.position, to: target });
    });
    return updates;
}

/**
 * Slots can be reused when positions lo-1..hi are non-empty and strictly
 * increasing, and position hi+1 (if any, and not empty) is greater than hi.
 * Empty positions after the range are fine: they always sort last.
 */
function canReuseSlots(sorted: readonly OrderItem[], lo: number, hi: number): boolean {
    const start = Math.max(0, lo - 1);
    for (let index = start; index <= hi; index++) {
        const current = sorted[index].position;
        if (current === null) return false;
        if (index > start && current <= (sorted[index - 1].position as number)) return false;
    }
    const next = hi + 1 < sorted.length ? sorted[hi + 1].position : null;
    return next === null || next > (sorted[hi].position as number);
}
