# Ordered Records Grid

A PCF control for model-driven apps that turns a subgrid into a list you can **put in order**. Drag a row to a new place, or use the up/down buttons, and the new order is saved to Dataverse straight away.

![Dragging a task to a new position, then moving another one down and back up with the arrow buttons](docs/demo.gif)

## Why

Subgrids in model-driven apps can sort by a column, but users can't simply say "this one goes first". The usual workaround is a number column that people edit record by record, which is slow and easily ends up with gaps and duplicates.

This control keeps that number column, but users never have to type in it:

- each record stores its position in a **Whole Number column** of its own table (for example `nl_order` on Task);
- the subgrid shows the records in that order, and users reorder them by **drag and drop** or with the **arrow buttons**;
- the control updates only the records whose position changed, so the order is still there when the form is reopened, and can be used in views, reports and flows.

It looks and works like the standard subgrid: the same columns as the view, row selection, the subgrid command bar (New, Delete, ...) and links to open records.

## Features

- **Drag and drop** from the ⋮⋮ handle, with a line that shows where the row will land.
- **Up/down buttons** at the end of each row (can be hidden).
- **Keyboard**: `Alt` + `↑` / `↓` moves the active row (see [Keyboard](#keyboard)).
- **Saved straight to Dataverse**, with no "saving" pop-ups. A message appears only if something goes wrong.
- **Normalize order**: renumbers the list 1 to N when positions are empty, repeated or have gaps.
- **Safe saves**: the control checks that the list hasn't changed since it was loaded before saving, and pauses reordering while a save is running.
- **Columns from the view**, including column widths. The order column is shown only if it's in the view.
- **Selection and commands**: select one or more rows and use the subgrid command bar as usual.
- **Links**: open the row's record, or related records from lookup columns (Lookup, Owner, Customer, Regarding).
- **Follows the app theme** (Fluent UI v9) and works with screen readers.
- **Languages**: English and Portuguese (Portugal).

<table>
  <tr>
    <th>Default</th>
    <th>Move buttons hidden, order column not in the view</th>
  </tr>
  <tr>
    <td valign="top"><img src="docs/overview.png" width="400" alt="Subgrid of tasks with the drag handle, a checkbox, Subject, Order, Owner, Due Date and Priority columns, and up/down buttons on each row. One row is selected."></td>
    <td valign="top"><img src="docs/no-move-buttons.png" width="400" alt="The same subgrid without the up/down buttons and without the Order column. Rows are reordered by drag and drop only."></td>
  </tr>
</table>

## Setup

The example below orders the **Tasks** of a contact. The same steps work for any 1:N subgrid.

### 1. Create the order column

On the table shown in the subgrid (the **child** table, e.g. *Task*, not *Contact*), create a column:

| Setting | Value |
|---|---|
| Data type | **Whole Number** |
| Format | **None** |
| Required | Optional. New records start without a position and are shown at the end. |
| Minimum value | `0` is recommended. |

Don't create an alternate key on this column: while a list is being reordered, two records can briefly have the same position.

### 2. Prepare the view

Choose (or create) the view the subgrid will use:

- it must include **every record of the sequence**: don't filter out records that are part of the order;
- the view's sort doesn't matter: the control always shows the records by the order column. The view's order is only used to break ties between records with an empty or repeated position, so a stable sort like *Created On* is a good choice;
- add the order column to the view only if you want users to see the numbers;


### 3. Add the control to the subgrid

1. Open the form of the **parent** table (e.g. *Contact*) in the form designer.
2. Select the subgrid (or add one) and set its **Table** and **Default view**.
3. Turn off **Show view selector** and **Show search box**. The control turns them off anyway, so users can't reorder only part of the list.
4. Set **Maximum number of rows** to the number of rows you want to see. The list scrolls after that, and the control loads up to 250 records no matter what this is set to.
5. In **Components**, select **+ Component** and choose **Ordered Records Grid**. If it isn't listed, select **Get more components** and add it from **Build by my org**.
6. Set **Order column** to the Whole Number column from step 1, and set **Show move buttons** (see the table below).
7. Select **Done**, then **Save and publish** the form.

<details>
<summary>Classic form designer</summary>

Select the subgrid > **Change Properties** > **Controls** > **Add Control...** > **Ordered Records Grid**. Set **Order column** with the pencil icon, choose where to use the control (Web, Phone, Tablet) and select **OK**. Then **Save** and **Publish**.
</details>

### Properties

| Property | Type | Description |
|---|---|---|
| Records | Dataset (from the subgrid) | The records and columns of the subgrid's view. Set automatically. |
| Order column | Whole Number (required) | The column on the subgrid's table where each record's position is saved. |
| Show move buttons | Yes / No | Shows the up/down buttons at the end of each row. Default: **Yes**. With **No**, users reorder by drag and drop, or with `Alt` + `↑` / `↓`. |

Users need permission to **read and update** the records in the subgrid, including the order column.

## Using the list

- **Drag** a row by its ⋮⋮ handle and drop it where the line shows. The rest of the row works as usual (select, open links).
- **Click ↑ or ↓** at the end of a row to move it one place.
- **Click a name** to open the record, or a lookup value to open the related record.
- **Select rows** with the checkboxes and use the subgrid command bar (New, Delete, ...).

### Normalize order

When some positions are empty, repeated or have gaps (for example after records were created or imported without a position), a **Normalize order** button appears under the list. After confirming, the list is renumbered from 1 to N, keeping the order currently shown. Only the records that need a new number are updated.

<img src="docs/normalize.png" width="760" alt="The Design homepage mock-ups task has no position and is shown at the end, two tasks share position 4, and the footer shows 'Some positions are empty or repeated.' next to a Normalize order button.">
<br> </br>
Records without a position are shown at the end of the list. Opening the subgrid never saves anything on its own: positions are only written when a user moves a row or normalizes the list.

### Keyboard

| Key | Action |
|---|---|
| `↑` / `↓`, `Home` / `End` | Move between rows |
| `Space` | Select or clear the row |
| `Enter` | Open the record |
| `Alt` + `↑` / `↓` | Move the row up or down (focus stays on the row) |
| `Tab` | Go to the links in the active row |
| `Escape` | Go back from a link to the row |

## Messages

When the list can't be reordered, it stays readable and a message says why:

<table>
  <tr>
    <td valign="top" width="50%">
      <strong>Read-only</strong><br>
      The form, the record or the user's permissions don't allow changes.<br><br>
      <img src="docs/read-only.png" width="382" alt="Warning: This list is read-only. The rows have no drag handles or buttons.">
    </td>
    <td valign="top" width="50%">
      <strong>Order column not configured</strong><br>
      <strong>Order column</strong> isn't set on the subgrid's component. Set it and publish the form.<br><br>
      <img src="docs/missing-order-column.png" width="382" alt="Error: Reordering is not available. The order column is not configured.">
    </td>
  </tr>
</table>

| Message | What to do |
|---|---|
| Only part of the list is loaded / more than 250 records | Reordering needs the whole sequence. Make sure the view returns all the records, up to 250. |
| The list is filtered | Clear the filter, so the list shows every record of the sequence. |
| Positions are empty or repeated | Use **Normalize order**, or confirm the renumbering when you move a row. |
| Records changed position since the list was loaded | Someone else changed the list. Nothing was saved: wait for it to reload and try again. |
| Only some records were updated before an error | Check permissions and the network. The list reloads; check the order and use **Normalize order** if needed. |

## Good to know

- **Up to 250 records** per list. Longer lists are shown, but can't be reordered.
- **The view must contain the whole sequence.** The control can't see records the view itself filters out.
- **No transactions.** The PCF Web API saves records one at a time. If one save fails, the earlier ones stay saved and the control tells you how many were updated.
- **Changes by other users** are checked just before saving, but not locked. If two people reorder the same list at the same moment, use **Normalize order** to tidy up.
- **Touch devices**: drag and drop needs a mouse. Keep the move buttons visible on tablets.
- **Column header sorting, search and view switching** are not available in this control, so the list always shows the full sequence in order.

## Deploy

To push the control from source to your own environment (for development and testing):

1. Create an authentication profile:
   ```bash
   pac auth create --url https://xyz.crm.dynamics.com
   ```
2. If you already have profiles, list them and select the one you want:
   ```bash
   pac auth list
   pac auth select --index <index of the profile>
   ```
3. Push the control:
   ```bash
   pac pcf push -pp <your publisher prefix>
   ```

## License

[MIT](LICENSE)
