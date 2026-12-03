/**
 * Persists position updates. Framework-free: the PCF WebAPI is injected as
 * `readPosition` / `writePosition`, so the behaviour is unit-testable.
 */
import { PositionUpdate } from "./ordering";

export interface PositionStore {
    /** Returns the position currently stored on the server for a record. */
    readPosition(id: string): Promise<number | null>;
    /** Writes a new position on a single record. */
    writePosition(id: string, position: number): Promise<void>;
}

export type SaveResult =
    | { kind: "success"; saved: number }
    /** The local plan became obsolete before the first write. */
    | { kind: "cancelled" }
    /** Some records changed on the server since they were loaded; nothing was written. */
    | { kind: "conflict"; changedIds: string[] }
    /** Writing stopped at the first failure; `saved` records were already written. */
    | { kind: "failed"; saved: number; total: number; failedId: string; message: string };

export interface SaveOptions {
    /** Revalidate after asynchronous reads, before any write starts. */
    canStartWrites?: () => boolean;
}

const READ_CONCURRENCY = 5;

class PositionReadError extends Error {
    constructor(public readonly id: string, message: string) {
        super(message);
    }
}

/**
 * 1. Re-reads the current position of every record about to change and aborts
 *    without writing when any of them differs from what the user saw
 *    (another user or process changed the sequence in the meantime).
 * 2. Writes the updates one at a time, in order, and stops at the first
 *    failure. Sequential writes keep a partial failure small and predictable:
 *    everything before `failedId` was written, nothing after it was.
 *
 * The PCF WebAPI has no transactional batch, so a failure part-way through
 * cannot be rolled back; the caller must refresh and tell the user.
 */
export async function saveUpdates(
    updates: readonly PositionUpdate[],
    store: PositionStore,
    options: SaveOptions = {}
): Promise<SaveResult> {
    const total = updates.length;
    if (total === 0) return { kind: "success", saved: 0 };

    let current: (number | null)[];
    try {
        current = await mapWithLimit(updates, READ_CONCURRENCY, async (u) => {
            try {
                return await store.readPosition(u.id);
            } catch (error) {
                throw new PositionReadError(u.id, getErrorMessage(error));
            }
        });
    } catch (error) {
        if (!(error instanceof PositionReadError)) throw error;
        return { kind: "failed", saved: 0, total, failedId: error.id, message: error.message };
    }
    const changedIds = updates.filter((u, index) => current[index] !== u.from).map((u) => u.id);
    if (changedIds.length > 0) return { kind: "conflict", changedIds };
    if (options.canStartWrites && !options.canStartWrites()) return { kind: "cancelled" };

    let saved = 0;
    for (const update of updates) {
        try {
            await store.writePosition(update.id, update.to);
        } catch (error) {
            return { kind: "failed", saved, total, failedId: update.id, message: getErrorMessage(error) };
        }
        saved++;
    }
    return { kind: "success", saved };
}

async function mapWithLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const results = new Array<R>(items.length);
    let next = 0;
    const worker = async (): Promise<void> => {
        while (next < items.length) {
            const index = next++;
            results[index] = await fn(items[index]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

/** Parses a raw Whole Number value coming from the dataset or the WebAPI. */
export function parsePosition(value: unknown): number | null {
    if (typeof value === "number") return Number.isFinite(value) ? Math.trunc(value) : null;
    if (typeof value === "string" && value.trim() !== "") {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
    }
    return null;
}

/** Extracts a readable message from WebAPI errors ({ errorCode, message }) and others. */
export function getErrorMessage(error: unknown): string {
    if (typeof error === "string" && error.trim() !== "") return error;
    if (error && typeof error === "object") {
        const message = (error as { message?: unknown }).message;
        if (typeof message === "string" && message.trim() !== "") return message;
    }
    return "";
}
