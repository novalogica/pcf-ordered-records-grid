import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GridRow, GridSnapshot, canNormalize, getReorderBlock, reorderContextKey } from "../lib/dataset";
import { PositionUpdate, planMove, planNormalize } from "../lib/ordering";
import { PositionStore, SaveResult, getErrorMessage, saveUpdates } from "../lib/save";
import { Translate } from "../lib/strings";

export type Phase = "idle" | "confirming" | "saving" | "refreshing" | "blocked";

export interface StatusMessage {
    intent: "error" | "info";
    title?: string;
    text: string;
}

export interface ReorderHost {
    createStore(entityType: string, orderColumn: string): PositionStore;
    confirm(title: string, text: string): Promise<boolean>;
    refresh(): void;
    setSelectedRecordIds(ids: string[]): void;
}

const REFRESH_TIMEOUT_MS = 15000;

interface Pending {
    order: string[] | null;
    positions: Map<string, number>;
}

interface Reconciliation {
    entityType: string;
    orderColumn: string | null;
    /** Full expected sequence after successful writes; null after a failure. */
    expected: Map<string, number | null> | null;
    baseline: number;
    requested: boolean;
    failed: boolean;
}

/** One operation at a time, including confirmation and server reconciliation. */
export function useReorder(snapshot: GridSnapshot, host: ReorderHost, t: Translate, isControlDisabled: boolean) {
    const [phase, setPhase] = useState<Phase>("idle");
    const [pending, setPending] = useState<Pending | null>(null);
    const [message, setMessage] = useState<StatusMessage | null>(null);
    const [announcement, setAnnouncement] = useState("");
    const busyRef = useRef(false);
    const waiting = useRef<Reconciliation | null>(null);
    const refreshTimer = useRef<number | undefined>();
    const mounted = useRef(true);

    // Detect even changes that revert while a confirmation is open.
    const key = reorderContextKey(snapshot, isControlDisabled);
    const latest = useRef({ snapshot, host, isControlDisabled, key, revision: 0 });
    if (latest.current.key !== key || latest.current.host !== host) latest.current.revision++;
    latest.current = { snapshot, host, isControlDisabled, key, revision: latest.current.revision };

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            window.clearTimeout(refreshTimer.current);
        };
    }, []);

    const finish = useCallback(() => {
        window.clearTimeout(refreshTimer.current);
        waiting.current = null;
        busyRef.current = false;
        setPending(null);
        setPhase("idle");
    }, []);

    const refreshFailed = useCallback(() => {
        window.clearTimeout(refreshTimer.current);
        if (waiting.current) waiting.current.failed = true;
        // A timeout is not evidence that the old data is safe to reorder.
        setPending(null);
        setAnnouncement("");
        setPhase("blocked");
        setMessage({ intent: "error", title: t("Error_RefreshTitle"), text: t("Error_Refresh") });
    }, [t]);

    useEffect(() => {
        const recovery = waiting.current;
        if (!recovery) return;
        if (!recovery.requested) {
            // Do not overlap a host refresh already in progress.
            if (snapshot.loading) return;
            recovery.requested = true;
            recovery.baseline = snapshot.dataRevision;
            try {
                host.refresh();
            } catch {
                refreshFailed();
            }
            return;
        }
        if (snapshot.loading) return;
        if (snapshot.loadError !== null) {
            recovery.baseline = Math.max(recovery.baseline, snapshot.dataRevision);
            if (!recovery.failed) refreshFailed();
            return;
        }
        if (snapshot.dataRevision <= recovery.baseline) return;

        const sameContext = snapshot.entityType === recovery.entityType && snapshot.orderColumn === recovery.orderColumn;
        const matches = sameContext && (!recovery.expected || (
            snapshot.rows.length === recovery.expected.size &&
            snapshot.rows.every((row) => recovery.expected?.has(row.id) && recovery.expected.get(row.id) === row.position)
        ));
        if (!matches) {
            setAnnouncement("");
            setMessage({ intent: "error", title: t("Error_RefreshTitle"), text: t("Error_RefreshChanged") });
        } else if (recovery.failed) {
            setMessage({ intent: "info", text: t("Status_Refreshed") });
        }
        // Fresh data: unlock, and report it if it differs from the expected order.
        finish();
    }, [snapshot, phase, host, finish, refreshFailed, t]);

    const reconcile = useCallback((start: GridSnapshot, expected: Map<string, number | null> | null) => {
        waiting.current = {
            entityType: start.entityType, orderColumn: start.orderColumn, expected,
            baseline: latest.current.snapshot.dataRevision, requested: false, failed: false,
        };
        setPhase("refreshing");
        refreshTimer.current = window.setTimeout(() => {
            if (mounted.current) refreshFailed();
        }, REFRESH_TIMEOUT_MS);
    }, [refreshFailed]);

    const rows: GridRow[] = useMemo(() => {
        if (!pending?.order) return snapshot.rows;
        const byId = new Map(snapshot.rows.map((r) => [r.id, r] as const));
        const ordered = pending.order.map((id) => byId.get(id)).filter((r): r is GridRow => !!r);
        const known = new Set(pending.order);
        return ordered.concat(snapshot.rows.filter((r) => !known.has(r.id)));
    }, [snapshot.rows, pending]);

    const displayPosition = useCallback(
        (row: GridRow): number | null => pending?.positions.get(row.id) ?? row.position,
        [pending]
    );

    const reportFailure = useCallback((error: unknown) => {
        const detail = getErrorMessage(error);
        setMessage({ intent: "error", title: t("Error_SaveTitle"), text: `${t("Error_Operation")}${detail ? ` ${t("Error_Details", detail)}` : ""}` });
    }, [t]);

    const handleResult = useCallback((result: SaveResult, start: GridSnapshot, updates: PositionUpdate[]) => {
        if (result.kind === "cancelled") {
            finish();
            setAnnouncement("");
            setMessage({ intent: "info", text: t("Error_PlanChanged") });
            return;
        }
        if (result.kind === "success") {
            const expected = new Map(start.rows.map((row) => [row.id, row.position] as const));
            updates.forEach((update) => expected.set(update.id, update.to));
            reconcile(start, expected);
            return;
        }
        if (result.kind === "conflict") {
            setMessage({ intent: "error", title: t("Error_ConflictTitle"), text: t("Error_Conflict", result.changedIds.length) });
        } else {
            const summary = result.saved === 0 ? t("Error_SaveNothing") : t("Error_SavePartial", result.saved, result.total);
            setMessage({ intent: "error", title: t("Error_SaveTitle"), text: result.message ? `${summary} ${t("Error_Details", result.message)}` : summary });
        }
        setPending(null);
        setAnnouncement("");
        reconcile(start, null);
    }, [finish, reconcile, t]);

    const execute = useCallback(async (
        start: GridSnapshot, revision: number, updates: PositionUpdate[], order: string[] | null,
        announce: string, confirmation?: { title: string; text: string }, normalizing = false
    ) => {
        busyRef.current = true;
        setMessage(null);
        let savingStarted = false;
        try {
            if (confirmation) {
                setPhase("confirming");
                const confirmed = await latest.current.host.confirm(confirmation.title, confirmation.text);
                if (!mounted.current) return;
                if (!confirmed) { finish(); return; }
            }
            const current = latest.current;
            const isAllowed = (value: typeof current) => normalizing
                ? canNormalize(value.snapshot, value.isControlDisabled)
                : getReorderBlock(value.snapshot, value.isControlDisabled) === null;
            if (revision !== current.revision || !isAllowed(current)) {
                finish();
                setMessage({ intent: "info", text: t("Error_PlanChanged") });
                return;
            }
            if (!start.orderColumn) { finish(); return; }
            const store = current.host.createStore(start.entityType, start.orderColumn);
            setPending({ order, positions: new Map(updates.map((u) => [u.id, u.to])) });
            setPhase("saving");
            setAnnouncement(announce);
            savingStarted = true;
            const result = await saveUpdates(updates, store, {
                canStartWrites: () => mounted.current && latest.current.revision === revision &&
                    isAllowed(latest.current),
            });
            if (mounted.current) handleResult(result, start, updates);
        } catch (error) {
            if (!mounted.current) return;
            setPending(null);
            setAnnouncement("");
            reportFailure(error);
            if (savingStarted) reconcile(start, null);
            else finish();
        }
    }, [finish, handleResult, reconcile, reportFailure, t]);

    const move = useCallback(async (from: number, to: number) => {
        const current = latest.current;
        if (busyRef.current || getReorderBlock(current.snapshot, current.isControlDisabled) !== null) return;
        if (!Number.isInteger(from) || !Number.isInteger(to)) return;
        const start = current.snapshot;
        const plan = planMove(start.rows, from, to);
        if (plan.strategy === "none" || plan.updates.length === 0) return;
        const label = start.rows[from].cells[rowLabelColumnName(start)] || t("Row_NoName");
        await execute(start, current.revision, plan.updates, plan.order, t("Announce_Moved", label, to + 1, plan.order.length),
            plan.touchesOutsideRange ? {
                title: t("Confirm_RenumberTitle"), text: t("Confirm_RenumberText", plan.updates.length, plan.order.length),
            } : undefined);
    }, [execute, t]);

    const normalize = useCallback(async () => {
        const current = latest.current;
        if (busyRef.current || !canNormalize(current.snapshot, current.isControlDisabled)) return;
        const start = current.snapshot;
        const updates = planNormalize(start.rows);
        if (updates.length === 0) {
            setMessage({ intent: "info", text: t("Status_AlreadyNormalized", start.rows.length) });
            return;
        }
        await execute(start, current.revision, updates, null, "", {
            title: t("Confirm_NormalizeTitle"), text: t("Confirm_NormalizeText", updates.length, start.rows.length),
        }, true);
    }, [execute, t]);

    return {
        rows, phase, busy: phase !== "idle", displayPosition, message,
        dismissMessage: () => { if (phase !== "blocked") setMessage(null); },
        announcement, move, normalize,
    };
}

/** Column used to name a row: the primary column, or the first one. */
export function rowLabelColumnName(snapshot: GridSnapshot): string {
    return (snapshot.columns.find((c) => c.isPrimary) ?? snapshot.columns[0])?.name ?? "";
}
