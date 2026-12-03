import * as React from "react";
import { FluentProvider, Theme, webLightTheme } from "@fluentui/react-components";
import { GridRow, GridSnapshot } from "./lib/dataset";
import { Translate } from "./lib/strings";
import { ReorderHost } from "./hooks/useReorder";
import { OrderedGrid } from "./components/OrderedGrid";

export interface AppProps {
    snapshot: GridSnapshot;
    theme?: Theme;
    isControlDisabled: boolean;
    showMoveButtons: boolean;
    host: ReorderHost;
    t: Translate;
    onOpen: (row: GridRow) => void | Promise<void>;
    onOpenLookup: (reference: ComponentFramework.EntityReference) => void | Promise<void>;
    /** Rows shown before the grid scrolls (the subgrid's "Maximum number of rows"); null = default height. */
    maxVisibleRows: number | null;
}

/**
 * Font stack of the platform grid. The host theme's "SegoeUI" web font has no
 * semibold face, so the header would be rendered as a synthesized bold.
 */
const PLATFORM_GRID_FONT = '"Segoe UI", "Segoe UI Web (West European)", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", sans-serif';

export function App({ theme, ...props }: AppProps) {
    const gridTheme = React.useMemo(() => ({ ...(theme ?? webLightTheme), fontFamilyBase: PLATFORM_GRID_FONT }), [theme]);
    return (
        <FluentProvider theme={gridTheme} style={{ backgroundColor: "transparent", width: "100%", minWidth: 0 }}>
            <OrderedGrid {...props} />
        </FluentProvider>
    );
}
