import { OrderedRecordsGrid } from "../OrderedRecordsGrid/index";
import { AppProps } from "../OrderedRecordsGrid/App";
import { IInputs } from "../OrderedRecordsGrid/generated/ManifestTypes";
import { column, fakeDataset } from "./helpers";

function setup() {
    const dataset = fakeDataset({
        columns: [column("position", { alias: "orderColumn" })],
        rows: [{ id: "a", values: { position: 1 } }, { id: "b", values: { position: 2 } }],
    });
    dataset.refresh = jest.fn();
    dataset.paging.setPageSize = jest.fn();
    const dialog = jest.fn(async () => ({ confirmed: true }));
    const updateRecord = jest.fn();
    const openForm = jest.fn(async () => ({}));
    dataset.openDatasetItem = jest.fn();
    const context = {
        parameters: { records: dataset, showMoveButtons: { raw: "1" } },
        updatedProperties: [] as string[],
        mode: { isControlDisabled: false },
        resources: { getString: (key: string) => key },
        navigation: { openConfirmDialog: dialog, openForm },
        webAPI: { updateRecord },
    } as unknown as ComponentFramework.Context<IInputs>;
    const control = new OrderedRecordsGrid();
    control.init(context);
    const update = (properties: string[] = []) => {
        context.updatedProperties = properties;
        return control.updateView(context).props as AppProps;
    };
    return { dataset, control, context, update, dialog, updateRecord, openForm };
}

describe("PCF host adapter", () => {
    it("returns failed lookup navigation to the UI for error handling", async () => {
        const s = setup();
        s.openForm.mockRejectedValueOnce(new Error("Access denied"));
        const props = s.update();
        const reference = { id: { guid: "c-1" }, etn: "contact", name: "Contact" };
        await expect(props.onOpenLookup(reference)).rejects.toThrow("Access denied");
        expect(s.openForm).toHaveBeenCalledWith({ entityName: "contact", entityId: "c-1" });
        expect(s.updateRecord).not.toHaveBeenCalled();
    });

    it("returns a synchronous dataset navigation failure as a rejected promise", async () => {
        const s = setup();
        s.dataset.openDatasetItem = () => { throw new Error("Unavailable"); };
        const props = s.update();
        await expect(props.onOpen(props.snapshot.rows[0])).rejects.toThrow("Unavailable");
    });

    it("propagates failed host confirmation for the operation to handle", async () => {
        const s = setup();
        s.dialog.mockRejectedValue(new Error("Dialog unavailable"));
        const props = s.update();
        await expect(props.host.confirm("Title", "Text")).rejects.toThrow("Dialog unavailable");
        expect(s.updateRecord).not.toHaveBeenCalled();
    });

    it("requests a larger page only once without writing records", () => {
        const s = setup();
        s.dataset.paging.hasNextPage = true;
        expect(s.update().snapshot.loading).toBe(true);
        s.update();
        expect(s.dataset.paging.setPageSize).toHaveBeenCalledTimes(1);
        expect(s.dataset.refresh).toHaveBeenCalledTimes(1);
        expect(s.updateRecord).not.toHaveBeenCalled();
    });
});

describe("PCF data delivery revision", () => {
    it("counts data deliveries but not initial, layout or selection renders", () => {
        const s = setup();
        expect(s.update().snapshot.dataRevision).toBe(0);
        expect(s.update(["layout"]).snapshot.dataRevision).toBe(0);
        expect(s.update(["dataset"]).snapshot.dataRevision).toBe(1);
        expect(s.update(["selectedRecordIds"]).snapshot.dataRevision).toBe(1);
        expect(s.update(["dataset"]).snapshot.dataRevision).toBe(2);
        expect(s.updateRecord).not.toHaveBeenCalled();
    });

    it("counts completed loading cycles without counting in-flight notifications", () => {
        const s = setup();
        s.dataset.loading = true;
        expect(s.update(["dataset"]).snapshot.dataRevision).toBe(0);
        expect(s.update(["layout"]).snapshot.dataRevision).toBe(0);
        s.dataset.loading = false;
        expect(s.update().snapshot.dataRevision).toBe(1);
        expect(s.update().snapshot.dataRevision).toBe(1);
    });
});
