/** Keys of the UI strings in strings/*.resx. */
export type StringKey =
    | "Grid_Label"
    | "Grid_Instructions"
    | "Grid_NavigationInstructions"
    | "Loading"
    | "Empty"
    | "Row_NoName"
    | "Row_Label"
    | "Position_Empty"
    | "Action_DragHandle"
    | "Column_Move"
    | "Action_MoveUp"
    | "Action_MoveDown"
    | "Action_Normalize"
    | "Action_Dismiss"
    | "Select_Row"
    | "Select_All"
    | "Footer_Count"
    | "Footer_Selected"
    | "Status_AlreadyNormalized"
    | "Error_LoadTitle"
    | "Error_SaveTitle"
    | "Error_SaveNothing"
    | "Error_SavePartial"
    | "Error_ConflictTitle"
    | "Error_Conflict"
    | "Error_Details"
    | "Error_Open"
    | "Block_filterUnknown"
    | "Block_tooManyRows"
    | "Error_PlanChanged"
    | "Error_Operation"
    | "Error_RefreshTitle"
    | "Error_Refresh"
    | "Error_RefreshChanged"
    | "Status_Refreshed"
    | "Block_Title"
    | "Block_missingOrderColumn"
    | "Block_readOnly"
    | "Block_partialData"
    | "Block_partialDataUnknown"
    | "Block_filtered"
    | "Health_Irregular"
    | "Health_Gaps"
    | "Confirm_RenumberTitle"
    | "Confirm_RenumberText"
    | "Confirm_NormalizeTitle"
    | "Confirm_NormalizeText"
    | "Confirm_Continue"
    | "Confirm_Cancel"
    | "Announce_Moved";

export type Translate = (key: StringKey, ...args: (string | number)[]) => string;

/** Replaces {0}, {1}, ... placeholders. */
export function formatString(template: string, args: readonly (string | number)[]): string {
    return template.replace(/\{(\d+)\}/g, (match, index: string) => {
        const value = args[Number(index)];
        return value === undefined ? match : String(value);
    });
}

export function createTranslate(getString: (key: string) => string): Translate {
    return (key, ...args) => formatString(getString(key) || key, args);
}
