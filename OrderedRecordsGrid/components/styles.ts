import { makeStyles, shorthands, tokens } from "@fluentui/react-components";

/**
 * All styles are Griffel atomic classes generated for this control only;
 * nothing targets elements outside the control's root.
 */
export const LEAD_COLUMN_WIDTH = 68;
/** Trailing column with the ↑/↓ buttons: 2 x 24px buttons, a 2px gap and the cell padding. */
export const MOVE_COLUMN_WIDTH = 68;

export const useGridStyles = makeStyles({
    root: {
        // One grid column of minmax(0, 1fr): the control asks for the full
        // width of its columns (max-content) but can be as narrow as the host
        // gives it (min-content 0). Host containers that size themselves to
        // their content therefore fill the available width without growing
        // past it, and a wide table scrolls horizontally inside the scroller.
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr)",
        rowGap: tokens.spacingVerticalS,
        width: "100%",
        minWidth: 0,
        boxSizing: "border-box",
        fontFamily: tokens.fontFamilyBase,
        fontSize: tokens.fontSizeBase300,
        color: tokens.colorNeutralForeground1,
    },
    scroller: {
        position: "relative",
        width: "100%",
        minWidth: 0,
        overflow: "auto",
        maxHeight: "560px",
        boxSizing: "border-box",
        backgroundColor: tokens.colorNeutralBackground1,
        // Keep the vertical scrollbar below the sticky column header, while
        // retaining one scroll container for horizontal alignment and drag.
        "&::-webkit-scrollbar-track:vertical": {
            marginTop: "43px",
        },
    },
    table: {
        // Fills the available width; below the columns' minimum widths the
        // scroller shows a horizontal scrollbar instead of squeezing them.
        width: "100%",
        tableLayout: "fixed",
        borderCollapse: "separate",
        borderSpacing: 0,
    },
    th: {
        position: "sticky",
        top: 0,
        zIndex: 2,
        ...shorthands.padding(0, tokens.spacingHorizontalS),
        ...shorthands.margin(0),
        verticalAlign: "middle",
        textAlign: "left",
        fontWeight: tokens.fontWeightSemibold,
        fontSize: tokens.fontSizeBase300,
        lineHeight: tokens.lineHeightBase300,
        // Set on the cell itself: the form's stylesheet gives bare th/td the
        // "SegoeUI" web font, which would win over the inherited font.
        fontFamily: tokens.fontFamilyBase,
        color: tokens.colorNeutralForeground1,
        backgroundColor: tokens.colorNeutralBackground1,
        ...shorthands.borderWidth(0),
        ...shorthands.borderBottom("1px", "solid", tokens.colorNeutralStroke2),
    },
    thLead: {
        paddingLeft: tokens.spacingHorizontalXS,
        paddingRight: 0,
    },
    headerCell: {
        display: "flex",
        alignItems: "center",
        height: "42px",
        minWidth: 0,
    },
    headerText: {
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
    },
    row: {
        backgroundColor: tokens.colorNeutralBackground1,
        outlineStyle: "none",
        ":hover": {
            backgroundColor: tokens.colorNeutralBackground1Hover,
        },
        ":focus-visible": {
            outlineStyle: "solid",
            outlineWidth: "2px",
            outlineColor: tokens.colorStrokeFocus2,
            outlineOffset: "-2px",
        },
    },
    rowBusy: {
        cursor: "progress",
    },
    // Light brand blue, like the selected row of the platform grid.
    rowSelected: {
        backgroundColor: tokens.colorBrandBackground2,
        ":hover": {
            backgroundColor: tokens.colorBrandBackground2Hover,
        },
    },
    rowDragging: {
        opacity: 0.45,
    },
    td: {
        height: "42px",
        fontFamily: tokens.fontFamilyBase,
        fontSize: tokens.fontSizeBase300,
        paddingLeft: tokens.spacingHorizontalS,
        paddingRight: tokens.spacingHorizontalS,
        ...shorthands.borderBottom("1px", "solid", tokens.colorNeutralStroke3),
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        verticalAlign: "middle",
    },
    // The position numbers sit slightly further in than the "Order" header.
    tdOrder: {
        paddingLeft: `calc(${tokens.spacingHorizontalS} + 2px)`,
    },
    tdLead: {
        paddingLeft: tokens.spacingHorizontalXS,
        paddingRight: 0,
    },
    dropBefore: {
        boxShadow: `inset 0 2px 0 0 ${tokens.colorCompoundBrandStroke}`,
    },
    dropAfter: {
        boxShadow: `inset 0 -2px 0 0 ${tokens.colorCompoundBrandStroke}`,
    },
    leadCell: {
        display: "flex",
        alignItems: "center",
        columnGap: tokens.spacingHorizontalXXS,
    },
    handle: {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        width: "20px",
        height: "28px",
        color: tokens.colorNeutralForeground3,
    },
    handleDraggable: {
        cursor: "grab",
        ":active": {
            cursor: "grabbing",
        },
        ":hover": {
            color: tokens.colorNeutralForeground1,
        },
    },
    handleHidden: {
        visibility: "hidden",
    },
    thMove: {
        paddingLeft: 0,
        paddingRight: 0,
    },
    tdMove: {
        paddingLeft: tokens.spacingHorizontalXS,
        paddingRight: tokens.spacingHorizontalS,
    },
    moveCell: {
        display: "flex",
        alignItems: "center",
        justifyContent: "flex-end",
        columnGap: tokens.spacingHorizontalXXS,
    },
    position: {
        // Keep position digits evenly spaced within the order column.
        textAlign: "left",
        fontVariantNumeric: "tabular-nums",
        color: tokens.colorNeutralForeground2,
        paddingRight: tokens.spacingHorizontalXS,
    },
    positionEmpty: {
        color: tokens.colorNeutralForeground4,
    },
    moveButton: {
        minWidth: "24px",
        width: "24px",
        height: "24px",
        paddingLeft: 0,
        paddingRight: 0,
    },
    cellLink: {
        maxWidth: "100%",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        display: "inline-block",
        verticalAlign: "middle",
        textAlign: "left",
        // Always underlined, like the links of the platform grid.
        textDecorationLine: "underline",
    },
    footer: {
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        columnGap: tokens.spacingHorizontalM,
        rowGap: tokens.spacingVerticalXS,
        minHeight: "24px",
        paddingLeft: tokens.spacingHorizontalXS,
        color: tokens.colorNeutralForeground3,
        fontSize: tokens.fontSizeBase200,
    },
    // Gap/duplicate notice at the right of the footer.
    health: {
        display: "inline-flex",
        alignItems: "center",
        columnGap: tokens.spacingHorizontalXS,
        marginLeft: "auto",
        color: tokens.colorNeutralForeground3,
    },
    healthIcon: {
        display: "inline-flex",
        flexShrink: 0,
        color: tokens.colorNeutralForeground3,
    },
    healthAction: {
        marginLeft: tokens.spacingHorizontalXS,
    },
    state: {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: "100%",
        boxSizing: "border-box",
        textAlign: "center",
        columnGap: tokens.spacingHorizontalS,
        minHeight: "96px",
        color: tokens.colorNeutralForeground2,
    },
    visuallyHidden: {
        position: "absolute",
        width: "1px",
        height: "1px",
        margin: "-1px",
        overflow: "hidden",
        clip: "rect(0 0 0 0)",
        whiteSpace: "nowrap",
        ...shorthands.border(0),
        ...shorthands.padding(0),
    },
});
