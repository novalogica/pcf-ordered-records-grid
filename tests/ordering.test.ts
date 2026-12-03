import { OrderItem, analyzeSequence, arrayMove, planMove, planNormalize, sortItems } from "../OrderedRecordsGrid/lib/ordering";

/** Builds items in view order: items("a:1", "b:", "c:3") -> b has no position. */
function items(...specs: string[]): OrderItem[] {
    return specs.map((spec, sourceIndex) => {
        const [id, raw] = spec.split(":");
        return { id, position: raw === "" || raw === undefined ? null : Number(raw), sourceIndex };
    });
}

const ids = (list: readonly { id: string }[]) => list.map((i) => i.id);

/** Applies a plan's updates and re-sorts, as the server + refresh would. */
function applyAndSort(sorted: OrderItem[], updates: { id: string; to: number }[]): OrderItem[] {
    const byId = new Map(updates.map((u) => [u.id, u.to]));
    return sortItems(sorted.map((i) => ({ ...i, position: byId.has(i.id) ? (byId.get(i.id) as number) : i.position })));
}

describe("sortItems", () => {
    it("sorts ascending by position with empty positions last", () => {
        expect(ids(sortItems(items("a:3", "b:", "c:1", "d:2")))).toEqual(["c", "d", "a", "b"]);
    });

    it("breaks ties by the view order, then by id, independently of input order", () => {
        const list = items("x:2", "y:1", "z:2", "w:");
        expect(ids(sortItems(list))).toEqual(["y", "x", "z", "w"]);
        expect(ids(sortItems([...list].reverse()))).toEqual(["y", "x", "z", "w"]);

        const sameIndex: OrderItem[] = [
            { id: "b", position: 1, sourceIndex: 0 },
            { id: "a", position: 1, sourceIndex: 0 },
        ];
        expect(ids(sortItems(sameIndex))).toEqual(["a", "b"]);
    });

    it("keeps several empty positions in view order", () => {
        expect(ids(sortItems(items("a:", "b:1", "c:", "d:")))).toEqual(["b", "a", "c", "d"]);
    });

    it("does not mutate its input", () => {
        const list = items("a:2", "b:1");
        sortItems(list);
        expect(ids(list)).toEqual(["a", "b"]);
    });
});

describe("analyzeSequence", () => {
    it("recognises a normalized sequence", () => {
        expect(analyzeSequence(sortItems(items("a:1", "b:2", "c:3")))).toEqual({
            emptyCount: 0,
            duplicateCount: 0,
            isNormalized: true,
        });
    });

    it("counts empty and repeated positions and gaps", () => {
        const health = analyzeSequence(sortItems(items("a:1", "b:1", "c:5", "d:", "e:")));
        expect(health).toEqual({ emptyCount: 2, duplicateCount: 1, isNormalized: false });
    });

    it("treats gaps and a non-1 start as not normalized", () => {
        expect(analyzeSequence(sortItems(items("a:10", "b:20"))).isNormalized).toBe(false);
        expect(analyzeSequence(sortItems(items("a:0", "b:1"))).isNormalized).toBe(false);
    });

    it("handles an empty list", () => {
        expect(analyzeSequence([])).toEqual({ emptyCount: 0, duplicateCount: 0, isNormalized: true });
    });
});

describe("arrayMove", () => {
    it("moves forwards and backwards", () => {
        expect(arrayMove(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
        expect(arrayMove(["a", "b", "c", "d"], 3, 1)).toEqual(["a", "d", "b", "c"]);
    });
});

describe("planMove", () => {
    const normalized = () => sortItems(items("a:1", "b:2", "c:3", "d:4", "e:5"));

    it("does nothing when the row is dropped where it was", () => {
        const plan = planMove(normalized(), 2, 2);
        expect(plan.strategy).toBe("none");
        expect(plan.updates).toEqual([]);
        expect(plan.order).toEqual(["a", "b", "c", "d", "e"]);
    });

    it("ignores out-of-range indexes", () => {
        expect(planMove(normalized(), -1, 2).strategy).toBe("none");
        expect(planMove(normalized(), 0, 5).strategy).toBe("none");
    });

    it("moves the last row to the first position, updating only the moved range", () => {
        const plan = planMove(normalized(), 4, 0);
        expect(plan.strategy).toBe("slots");
        expect(plan.order).toEqual(["e", "a", "b", "c", "d"]);
        expect(plan.updates).toEqual([
            { id: "e", from: 5, to: 1 },
            { id: "a", from: 1, to: 2 },
            { id: "b", from: 2, to: 3 },
            { id: "c", from: 3, to: 4 },
            { id: "d", from: 4, to: 5 },
        ]);
        expect(plan.touchesOutsideRange).toBe(false);
    });

    it("moves the first row to the last position", () => {
        const plan = planMove(normalized(), 0, 4);
        expect(plan.order).toEqual(["b", "c", "d", "e", "a"]);
        expect(plan.updates.find((u) => u.id === "a")).toEqual({ id: "a", from: 1, to: 5 });
        expect(plan.updates).toHaveLength(5);
    });

    it("swaps two neighbours for a single step (the up/down buttons)", () => {
        const plan = planMove(normalized(), 2, 1);
        expect(plan.order).toEqual(["a", "c", "b", "d", "e"]);
        expect(plan.updates).toEqual([
            { id: "c", from: 3, to: 2 },
            { id: "b", from: 2, to: 3 },
        ]);
    });

    it("keeps existing gaps and leaves rows outside the range untouched", () => {
        const sorted = sortItems(items("a:10", "b:20", "c:30", "d:40"));
        const plan = planMove(sorted, 2, 1);
        expect(plan.strategy).toBe("slots");
        expect(plan.updates).toEqual([
            { id: "c", from: 30, to: 20 },
            { id: "b", from: 20, to: 30 },
        ]);
        expect(ids(applyAndSort(sorted, plan.updates))).toEqual(plan.order);
    });

    it("renumbers when the moved row has no position, asking to confirm if others change", () => {
        // A new record without position at the end, dragged to the top.
        const sorted = sortItems(items("a:1", "b:2", "c:3", "n:"));
        const plan = planMove(sorted, 3, 0);
        expect(plan.strategy).toBe("renumber");
        expect(plan.order).toEqual(["n", "a", "b", "c"]);
        expect(plan.updates).toEqual([
            { id: "n", from: null, to: 1 },
            { id: "a", from: 1, to: 2 },
            { id: "b", from: 2, to: 3 },
            { id: "c", from: 3, to: 4 },
        ]);
        // Every changed row is inside the moved range.
        expect(plan.touchesOutsideRange).toBe(false);
    });

    it("flags renumbering that changes rows the user did not move", () => {
        const sorted = sortItems(items("a:1", "b:2", "n:", "m:"));
        const plan = planMove(sorted, 2, 0); // n to the top; m (outside range) also gets a number
        expect(plan.strategy).toBe("renumber");
        expect(plan.updates.map((u) => u.id)).toContain("m");
        expect(plan.touchesOutsideRange).toBe(true);
    });

    it("renumbers when positions around the move are repeated", () => {
        const sorted = sortItems(items("a:1", "b:1", "c:2"));
        const plan = planMove(sorted, 2, 0);
        expect(plan.strategy).toBe("renumber");
        expect(plan.order).toEqual(["c", "a", "b"]);
        expect(ids(applyAndSort(sorted, plan.updates))).toEqual(plan.order);
    });

    it("can use slots next to a duplicate that is outside the neighbourhood", () => {
        const sorted = sortItems(items("a:1", "b:1", "c:2", "d:3", "e:4"));
        const plan = planMove(sorted, 4, 3); // swap d and e
        expect(plan.strategy).toBe("slots");
        expect(plan.updates).toHaveLength(2);
        expect(ids(applyAndSort(sorted, plan.updates))).toEqual(plan.order);
    });

    it("always produces an order that survives a round trip through the server", () => {
        const cases = [
            items("a:1", "b:2", "c:3", "d:4"),
            items("a:5", "b:", "c:5", "d:1", "e:"),
            items("a:", "b:", "c:"),
            items("a:3", "b:3", "c:3"),
            items("a:10", "b:11", "c:30", "d:"),
        ];
        for (const list of cases) {
            const sorted = sortItems(list);
            for (let from = 0; from < sorted.length; from++) {
                for (let to = 0; to < sorted.length; to++) {
                    const plan = planMove(sorted, from, to);
                    expect(ids(applyAndSort(sorted, plan.updates))).toEqual(plan.order);
                }
            }
        }
    });
});

describe("planNormalize", () => {
    it("returns nothing for an already normalized list", () => {
        expect(planNormalize(sortItems(items("a:1", "b:2", "c:3")))).toEqual([]);
    });

    it("fills empty positions at the end and resolves duplicates in display order", () => {
        const sorted = sortItems(items("a:2", "b:2", "c:", "d:7"));
        expect(ids(sorted)).toEqual(["a", "b", "d", "c"]);
        expect(planNormalize(sorted)).toEqual([
            { id: "a", from: 2, to: 1 },
            { id: "b", from: 2, to: 2 },
            { id: "d", from: 7, to: 3 },
            { id: "c", from: null, to: 4 },
        ].filter((u) => u.from !== u.to));
    });

    it("closes gaps without changing the visible order", () => {
        const sorted = sortItems(items("a:10", "b:20", "c:30"));
        const updates = planNormalize(sorted);
        expect(updates.map((u) => u.to)).toEqual([1, 2, 3]);
        expect(ids(applyAndSort(sorted, updates))).toEqual(ids(sorted));
    });
});
