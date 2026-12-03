import * as React from "react";
import { IInputs, IOutputs } from "./generated/ManifestTypes";
import { App, AppProps } from "./App";
import { GridRow, MAX_PAGE_SIZE, buildSnapshot } from "./lib/dataset";
import { PositionStore, parsePosition } from "./lib/save";
import { Translate, createTranslate } from "./lib/strings";
import { ReorderHost } from "./hooks/useReorder";

export class OrderedRecordsGrid implements ComponentFramework.ReactControl<IInputs, IOutputs> {
    private context: ComponentFramework.Context<IInputs>;
    private t: Translate;
    private host: ReorderHost;
    private pageSizeRequested = false;
    private dataRevision = 0;
    private wasLoading = false;
    /** The subgrid's "Maximum number of rows", read before the control enlarges the page. */
    private maxVisibleRows: number | null = null;

    public init(context: ComponentFramework.Context<IInputs>): void {
        this.context = context;
        this.t = createTranslate((key) => this.context.resources.getString(key));
        this.host = {
            createStore: (entityType, orderColumn) => this.createStore(entityType, orderColumn),
            confirm: (title, text) => this.confirm(title, text),
            refresh: () => this.context.parameters.records.refresh(),
            setSelectedRecordIds: (ids) => this.context.parameters.records.setSelectedRecordIds(ids),
        };
    }

    public updateView(context: ComponentFramework.Context<IInputs>): React.ReactElement {
        this.context = context;
        const dataset = context.parameters.records;
        // PCF reports fresh records via "dataset". A completed loading cycle
        // also supports hosts that do not populate updatedProperties.
        if (!dataset.loading && (context.updatedProperties.includes("dataset") || this.wasLoading)) {
            this.dataRevision++;
        }
        this.wasLoading = dataset.loading;
        let snapshot = buildSnapshot(dataset, this.dataRevision);

        // Before any change by the control, the page size is the subgrid's
        // "Maximum number of rows": the grid shows that many rows and scrolls
        // for the rest, like the platform subgrid.
        if (this.maxVisibleRows === null && !this.pageSizeRequested && dataset.paging.pageSize > 0) {
            this.maxVisibleRows = dataset.paging.pageSize;
        }

        // The subgrid's page size is often small. Ask once for a bigger page so
        // the whole sequence is loaded; if it still does not fit, reordering is
        // disabled (see getReorderBlock). This never writes any record.
        const pageIsFull = dataset.paging.pageSize >= MAX_PAGE_SIZE;
        if (!this.pageSizeRequested && !dataset.loading && dataset.paging.hasNextPage && !pageIsFull) {
            this.pageSizeRequested = true;
            dataset.paging.setPageSize(MAX_PAGE_SIZE);
            dataset.refresh();
            snapshot = { ...snapshot, loading: true };
        }

        const props: AppProps = {
            snapshot,
            theme: context.fluentDesignLanguage?.tokenTheme,
            isControlDisabled: context.mode.isControlDisabled,
            // Enum property: "0" = No; anything else (including unset) = Yes.
            showMoveButtons: context.parameters.showMoveButtons?.raw !== "0",
            host: this.host,
            t: this.t,
            onOpen: this.openRecord,
            onOpenLookup: this.openLookup,
            maxVisibleRows: this.maxVisibleRows,
        };
        return React.createElement(App, props);
    }

    public getOutputs(): IOutputs {
        return {};
    }

    public destroy(): void {
        // Nothing to clean up: React unmounting is handled by the framework.
    }

    private openRecord = async (row: GridRow): Promise<void> => {
        await this.context.parameters.records.openDatasetItem(row.reference);
    };

    private openLookup = async (reference: ComponentFramework.EntityReference): Promise<void> => {
        if (!reference.etn) return;
        await this.context.navigation.openForm({ entityName: reference.etn, entityId: reference.id.guid });
    };

    private createStore(entityType: string, orderColumn: string): PositionStore {
        const webAPI = this.context.webAPI;
        return {
            readPosition: async (id) => {
                const record = await webAPI.retrieveRecord(entityType, id, `?$select=${orderColumn}`);
                return parsePosition(record[orderColumn]);
            },
            writePosition: async (id, position) => {
                await webAPI.updateRecord(entityType, id, { [orderColumn]: position });
            },
        };
    }

    private async confirm(title: string, text: string): Promise<boolean> {
        const result = await this.context.navigation.openConfirmDialog({
            title,
            text,
            confirmButtonLabel: this.t("Confirm_Continue"),
            cancelButtonLabel: this.t("Confirm_Cancel"),
        });
        return result.confirmed;
    }
}
