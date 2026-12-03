type Column = ComponentFramework.PropertyHelper.DataSetApi.Column;

export function column(name: string, extra: Partial<Column> = {}): Column {
    return { name, displayName: name.toUpperCase(), dataType: "SingleLine.Text", alias: name, order: 0, visualSizeFactor: 120, ...extra };
}

/** Minimal fake of the PCF dataset with just what buildSnapshot reads. */
export function fakeDataset(opts: {
    columns: Column[];
    rows: { id: string; values: Record<string, unknown> }[];
    paging?: Partial<ComponentFramework.PropertyHelper.DataSetApi.Paging>;
    filter?: { conditions: unknown[]; filters?: unknown[] } | null;
}): ComponentFramework.PropertyTypes.DataSet {
    const records: Record<string, unknown> = {};
    for (const row of opts.rows) {
        records[row.id] = {
            getRecordId: () => row.id,
            getValue: (c: string) => row.values[c],
            getFormattedValue: (c: string) => formatted(row.values[c]),
            getNamedReference: () => ({ id: { guid: row.id }, etn: "nl_item", name: String(row.values.nl_name ?? "") }),
        };
    }
    return {
        columns: opts.columns,
        records,
        sortedRecordIds: opts.rows.map((r) => r.id),
        loading: false,
        error: false,
        errorMessage: "",
        paging: { hasNextPage: false, hasPreviousPage: false, totalResultCount: opts.rows.length, pageSize: 50, ...opts.paging },
        filtering: { getFilter: () => opts.filter ?? undefined },
        getTargetEntityType: () => "nl_item",
        getTitle: () => "Items",
    } as unknown as ComponentFramework.PropertyTypes.DataSet;
}


/** Like the platform: a lookup is formatted as the related record's name. */
function formatted(value: unknown): string {
    if (value === undefined || value === null) return "";
    if (typeof value === "object") return String((value as { name?: string }).name ?? "");
    return String(value);
}
