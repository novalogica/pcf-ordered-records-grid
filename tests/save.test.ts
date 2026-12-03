import { PositionStore, getErrorMessage, parsePosition, saveUpdates } from "../OrderedRecordsGrid/lib/save";
import { PositionUpdate } from "../OrderedRecordsGrid/lib/ordering";

/** In-memory store; `failOn` makes the write of that id reject like the WebAPI does. */
function memoryStore(initial: Record<string, number | null>, failOn?: string) {
    const data = { ...initial };
    const writes: string[] = [];
    const store: PositionStore = {
        readPosition: async (id) => (id in data ? data[id] : null),
        writePosition: async (id, position) => {
            if (id === failOn) throw { errorCode: 2147746325, message: "Principal user is missing prvWrite privilege." };
            writes.push(id);
            data[id] = position;
        },
    };
    return { store, data, writes };
}

const updates: PositionUpdate[] = [
    { id: "c", from: 3, to: 1 },
    { id: "a", from: 1, to: 2 },
    { id: "b", from: 2, to: 3 },
];

describe("saveUpdates", () => {
    it.each(["a", "b"])("identifies the failed preflight read %s rather than the first update", async (failedId) => {
        const { store, writes } = memoryStore({ a: 1, b: 2, c: 3 });
        const read = store.readPosition;
        store.readPosition = async (id) => {
            if (id === failedId) throw { message: "Read denied" };
            return read(id);
        };
        expect(await saveUpdates(updates, store)).toEqual({
            kind: "failed", saved: 0, total: 3, failedId, message: "Read denied",
        });
        expect(writes).toEqual([]);
    });
    it("writes every update in order and reports the saved count", async () => {
        const { store, data, writes } = memoryStore({ a: 1, b: 2, c: 3 });
        const result = await saveUpdates(updates, store);

        expect(result).toEqual({ kind: "success", saved: 3 });
        expect(writes).toEqual(["c", "a", "b"]);
        expect(data).toEqual({ a: 2, b: 3, c: 1 });
    });

    it("does nothing for an empty plan", async () => {
        const { store, writes } = memoryStore({});
        expect(await saveUpdates([], store)).toEqual({ kind: "success", saved: 0 });
        expect(writes).toEqual([]);
    });

    it("stops at the first failed write and reports what was saved", async () => {
        const { store, data, writes } = memoryStore({ a: 1, b: 2, c: 3 }, "a");
        const result = await saveUpdates(updates, store);

        expect(result).toEqual({
            kind: "failed",
            saved: 1,
            total: 3,
            failedId: "a",
            message: "Principal user is missing prvWrite privilege.",
        });
        // c was written, a failed, b was never attempted.
        expect(writes).toEqual(["c"]);
        expect(data).toEqual({ a: 1, b: 2, c: 1 });
    });

    it("reports a failure on the very first write as nothing saved", async () => {
        const { store, writes } = memoryStore({ a: 1, b: 2, c: 3 }, "c");
        const result = await saveUpdates(updates, store);
        expect(result).toMatchObject({ kind: "failed", saved: 0, total: 3, failedId: "c" });
        expect(writes).toEqual([]);
    });

    it("writes nothing when a record changed on the server since it was loaded", async () => {
        const { store, writes } = memoryStore({ a: 1, b: 9, c: 3 });
        const result = await saveUpdates(updates, store);
        expect(result).toEqual({ kind: "conflict", changedIds: ["b"] });
        expect(writes).toEqual([]);
    });

    it("detects a position that was filled in by someone else", async () => {
        const { store } = memoryStore({ n: 4 });
        const result = await saveUpdates([{ id: "n", from: null, to: 1 }], store);
        expect(result).toEqual({ kind: "conflict", changedIds: ["n"] });
    });

    it("fails without writing when the pre-check read fails", async () => {
        const writes: string[] = [];
        const store: PositionStore = {
            readPosition: async () => {
                throw new Error("Network error");
            },
            writePosition: async (id) => {
                writes.push(id);
            },
        };
        const result = await saveUpdates(updates, store);
        expect(result).toMatchObject({ kind: "failed", saved: 0, total: 3, message: "Network error" });
        expect(writes).toEqual([]);
    });
});

describe("parsePosition", () => {
    it.each([
        [5, 5],
        [0, 0],
        [-2, -2],
        [3.7, 3],
        ["12", 12],
        [" 4 ", 4],
        ["", null],
        ["abc", null],
        [null, null],
        [undefined, null],
        [Number.NaN, null],
        [{}, null],
    ])("parses %p as %p", (input, expected) => {
        expect(parsePosition(input)).toBe(expected);
    });
});

describe("getErrorMessage", () => {
    it("reads WebAPI error objects, Errors and strings", () => {
        expect(getErrorMessage({ errorCode: 1, message: "Denied" })).toBe("Denied");
        expect(getErrorMessage(new Error("Boom"))).toBe("Boom");
        expect(getErrorMessage("Plain")).toBe("Plain");
        expect(getErrorMessage(undefined)).toBe("");
        expect(getErrorMessage({})).toBe("");
    });
});
