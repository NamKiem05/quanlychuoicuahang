/**
 * Excel 2003 XML workbooks (.xls opened by Excel, LibreOffice and Google Sheets) for the store
 * reports: end-of-day report and the finance reports. No imports, so unit tests load it directly.
 */

export type SheetCell = string | number;

export function escapeXml(value: unknown) {
  return String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

/** Text that Excel would read as a formula is prefixed, so a customer name cannot run anything. */
export function safeText(value: string) {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function cell(value: SheetCell, style?: string) {
  const type = typeof value === "number" ? "Number" : "String";
  return `<Cell${style ? ` ss:StyleID="${style}"` : ""}><Data ss:Type="${type}">${escapeXml(typeof value === "string" ? safeText(value) : value)}</Data></Cell>`;
}

/** One worksheet: a bold header row, the rows (numbers formatted #,##0) and an optional bold total row. */
export function sheet(name: string, header: string[], rows: SheetCell[][], total?: SheetCell[]) {
  const body = rows.map((row) => `<Row>${row.map((value) => cell(value, typeof value === "number" ? "money" : undefined)).join("")}</Row>`).join("");
  return `<Worksheet ss:Name="${escapeXml(name)}"><Table>`
    + `<Row>${header.map((label) => cell(label, "head")).join("")}</Row>${body}`
    + (total ? `<Row>${total.map((value) => cell(value, "total")).join("")}</Row>` : "")
    + `</Table></Worksheet>`;
}

const styles = `<Styles><Style ss:ID="head"><Font ss:Bold="1"/><Interior ss:Color="#E8F1FF" ss:Pattern="Solid"/></Style>`
  + `<Style ss:ID="money"><NumberFormat ss:Format="#,##0"/></Style>`
  + `<Style ss:ID="total"><Font ss:Bold="1"/><NumberFormat ss:Format="#,##0"/></Style></Styles>`;

/** The workbook made of the given worksheets (from sheet()). */
export function workbook(sheets: string[]) {
  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>`
    + `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">`
    + styles + sheets.join("") + `</Workbook>`;
}

/** Download headers of a workbook or CSV built for the signed-in owner. */
export function downloadHeaders(contentType: string, filename: string) {
  return {
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
}
