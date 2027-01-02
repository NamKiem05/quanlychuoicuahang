import { deflateRawSync } from "node:zlib";

/**
 * Excel workbooks (.xlsx) of the store reports: orders, end of day, finance, customers and refunds.
 * One look for all: title and store on top, blue header that stays while scrolling, filters, borders,
 * amounts with ₫, real dates, columns wide enough for their content, and a page setup ready to print.
 * Server only (zlib); no project imports, so unit tests load it directly.
 */

export type SheetCell = string | number | null;
/** date: "2026-12-31"; month: "2026-12"; datetime: an ISO timestamp, shown in Vietnam time; percent: 51.1 is 51,1%. */
export type CellKind = "text" | "center" | "number" | "money" | "deduction" | "percent" | "date" | "month" | "datetime";
export type Column = { label: string; kind?: CellKind };
export type TableSheet = { name: string; title: string; note?: string; columns: Column[]; rows: SheetCell[][]; total?: SheetCell[] };
/** A list of figures: a section name, or a label with its value. `strong` marks the results. */
export type Fact = { section: string } | { label: string; value: SheetCell; kind?: CellKind; strong?: boolean };
export type FactSheet = { name: string; title: string; note?: string; facts: Fact[] };
export type ReportSheet = TableSheet | FactSheet;
/** `about`: lines under the title of every sheet (store, period, filters). */
export type Workbook = { about: string[]; sheets: ReportSheet[] };

export const xlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Download headers of a file built for the signed-in member. */
export function downloadHeaders(contentType: string, filename: string) {
  return {
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
}

const isTable = (sheet: ReportSheet): sheet is TableSheet => "columns" in sheet;
const unit = (kind?: CellKind) => kind === "money" || kind === "deduction" ? " (VND)" : kind === "percent" ? " (%)" : "";

/** The same sheet as plain rows for a CSV file: units go to the labels, values stay raw. `about` lines read "label: value". */
export function sheetCsvRows(sheet: ReportSheet, about: string[] = []): { header: string[]; rows: SheetCell[][] } {
  if (isTable(sheet)) {
    return { header: sheet.columns.map((column) => column.label + unit(column.kind)), rows: sheet.total ? [...sheet.rows, sheet.total] : sheet.rows };
  }
  const facts = sheet.facts.flatMap((fact) => "section" in fact ? [] : [[fact.label + unit(fact.kind), fact.value]]);
  return { header: ["Chỉ số", "Giá trị"], rows: [...about.map((line) => [line.slice(0, line.indexOf(": ")), line.slice(line.indexOf(": ") + 2)]), ...facts, ...(sheet.note ? [["Ghi chú", sheet.note]] : [])] };
}

function escapeXml(value: string) {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ---------------------------------------------------------------- Styles
const kinds: CellKind[] = ["text", "center", "number", "money", "deduction", "percent", "date", "month", "datetime"];
const formats: Partial<Record<CellKind, string>> = {
  number: "#,##0;[Red]-#,##0", money: '#,##0" ₫";[Red]-#,##0" ₫"', deduction: '#,##0" ₫";-#,##0" ₫"', percent: '0.0"%";[Red]-0.0"%"',
  date: "dd/mm/yyyy", month: "mm/yyyy", datetime: "dd/mm/yyyy hh:mm",
};
const surfaces = ["plain", "stripe", "total"] as const;
type Surface = (typeof surfaces)[number];
const named = { title: 1, about: 2, head: 3, headRight: 4, section: 5, note: 6, empty: 7 } as const;
const firstCellStyle = Object.keys(named).length + 1;
const cellStyle = (kind: CellKind, surface: Surface) => firstCellStyle + surfaces.indexOf(surface) * kinds.length + kinds.indexOf(kind);
const numeric = (kind: CellKind) => ["number", "money", "deduction", "percent"].includes(kind);

const font = (size: number, color: string, bold = false, italic = false) =>
  `<font>${bold ? "<b/>" : ""}${italic ? "<i/>" : ""}<sz val="${size}"/><color rgb="FF${color}"/><name val="Arial"/><family val="2"/></font>`;
const fill = (color: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`;
const border = (color: string, top = "thin", topColor = color) => `<border>${["left", "right", "top", "bottom"]
  .map((side) => `<${side} style="${side === "top" ? top : "thin"}"><color rgb="FF${side === "top" ? topColor : color}"/></${side}>`).join("")}<diagonal/></border>`;
const xf = (format: number, fontId: number, fillId: number, borderId: number, align: string) =>
  `<xf numFmtId="${format}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" ${align}/></xf>`;

function stylesXml() {
  const formatIds = new Map(Object.keys(formats).map((kind, index) => [kind, 164 + index]));
  const cells = surfaces.flatMap((surface) => kinds.map((kind) => xf(
    formatIds.get(kind) ?? 0, surface === "total" ? 1 : 0, { plain: 0, stripe: 3, total: 4 }[surface], surface === "total" ? 2 : 1,
    kind === "text" ? 'horizontal="left" indent="1" wrapText="1"' : numeric(kind) ? 'horizontal="right" indent="1"' : 'horizontal="center"')));
  return `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + `<numFmts count="${formatIds.size}">${[...formatIds].map(([kind, id]) => `<numFmt numFmtId="${id}" formatCode="${escapeXml(formats[kind as CellKind]!)}"/>`).join("")}</numFmts>`
    + `<fonts count="6">${font(10, "1F2937")}${font(10, "132C4C", true)}${font(16, "132C4C", true)}${font(10, "56657A")}${font(10, "FFFFFF", true)}${font(9, "56657A", false, true)}</fonts>`
    + `<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill("1B66D3")}${fill("F5F8FD")}${fill("DFEAFB")}</fills>`
    + `<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border>${border("D9E1EC")}${border("D9E1EC", "medium", "1B66D3")}</borders>`
    + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>`
    + `<cellXfs count="${firstCellStyle + cells.length}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>`
    + xf(0, 2, 0, 0, 'horizontal="left"') + xf(0, 3, 0, 0, 'horizontal="left"')
    + xf(0, 4, 2, 1, 'horizontal="center" wrapText="1"') + xf(0, 4, 2, 1, 'horizontal="right" indent="1" wrapText="1"')
    + xf(0, 4, 2, 1, 'horizontal="left" indent="1"') + xf(0, 5, 0, 0, 'horizontal="left" wrapText="1"') + xf(0, 3, 0, 1, 'horizontal="center"')
    + cells.join("") + `</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

// ---------------------------------------------------------------- Cells
const day = 86_400_000;
const epoch = Date.UTC(1899, 11, 30);

/** The value Excel stores: dates become day numbers; a date that cannot be read stays text. */
function stored(value: SheetCell, kind: CellKind): string | number | null {
  if (value === null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value || 0 : null;
  if (kind !== "date" && kind !== "month" && kind !== "datetime") return value;
  const time = Date.parse(kind === "datetime" ? value : `${value}${kind === "month" ? "-01" : ""}T00:00:00Z`);
  if (!Number.isFinite(time)) return value;
  return kind === "datetime" ? Math.floor((time + 7 * 3_600_000 - epoch) / 60_000) / 1440 : (time - epoch) / day;
}

/** Characters the cell needs on one line. */
function shownLength(value: SheetCell, kind: CellKind) {
  if (value === null || value === "") return 0;
  if (kind === "datetime") return 16;
  if (kind === "date") return 10;
  if (kind === "month") return 7;
  if (typeof value === "string") return Math.max(...value.split("\n").map((line) => line.length));
  return Math.round(value).toLocaleString("vi-VN").length + (kind === "money" || kind === "deduction" ? 2 : kind === "percent" ? 3 : 0);
}

const columnName = (index: number): string => (index >= 26 ? columnName(Math.floor(index / 26) - 1) : "") + String.fromCharCode(65 + (index % 26));
const linesOf = (text: string, width: number) => text.split("\n").reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / width)), 0);

class Strings {
  private ids = new Map<string, number>();
  id(text: string) {
    const known = this.ids.get(text);
    if (known !== undefined) return known;
    this.ids.set(text, this.ids.size);
    return this.ids.size - 1;
  }
  xml() {
    return `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" uniqueCount="${this.ids.size}">`
      + [...this.ids.keys()].map((text) => `<si><t xml:space="preserve">${escapeXml(text)}</t></si>`).join("") + `</sst>`;
  }
}

function sheetXml(sheet: ReportSheet, about: string[], strings: Strings, active: boolean) {
  const rows: string[] = [];
  const merges: string[] = [];
  const table = isTable(sheet);
  const columns: Column[] = table ? sheet.columns : [{ label: "" }, { label: "" }];
  const last = columnName(columns.length - 1);

  // Text is always stored as text (shared strings), so a name starting with "=" never becomes a formula.
  const cell = (column: number, row: number, value: string | number | null, style: number, formula?: string) => {
    const at = `r="${columnName(column)}${row}" s="${style}"`;
    if (value === null) return `<c ${at}/>`;
    if (typeof value === "string") return `<c ${at} t="s"><v>${strings.id(value.slice(0, 32_000))}</v></c>`;
    return `<c ${at}>${formula ? `<f>${formula}</f>` : ""}<v>${value}</v></c>`;
  };
  const addRow = (cells: (row: number) => string, height?: number) => {
    const row = rows.length + 1;
    rows.push(`<row r="${row}"${height ? ` ht="${height}" customHeight="1"` : ""}>${cells(row)}</row>`);
    return row;
  };
  const merged = (value: string, style: number, height: number) => {
    const row = addRow((at) => columns.map((_, index) => cell(index, at, index ? null : value, style)).join(""), height);
    if (columns.length > 1) merges.push(`A${row}:${last}${row}`);
  };

  const widths = table
    ? columns.map((column, index) => {
      const kind = column.kind ?? "text";
      const longest = [...sheet.rows, ...(sheet.total ? [sheet.total] : [])].reduce((most, row) => Math.max(most, shownLength(row[index] ?? null, kind)), 0);
      // Only long headers take two lines; the filter arrow needs room too.
      const label = (column.label.length <= 16 ? column.label.length : Math.max(...column.label.split(" ").map((word) => word.length), Math.ceil(column.label.length / 2) + 2)) + 5;
      return Math.min(44, Math.max(11, label, Math.ceil(longest * 1.1) + 4));
    })
    : [56, 30];
  const totalWidth = widths.reduce((sum, width) => sum + width, 0);

  addRow((row) => cell(0, row, sheet.title, named.title), 28);
  for (const line of about) addRow((row) => cell(0, row, line, named.about), 16);
  addRow(() => "", 9);

  let headRow = 0;
  let filter = "";
  if (table) {
    const twoLines = columns.some((column, index) => column.label.length + 3 > widths[index]);
    headRow = addRow((row) => columns.map((column, index) => cell(index, row, column.label, numeric(column.kind ?? "text") ? named.headRight : named.head)).join(""), twoLines ? 32 : 22);
    sheet.rows.forEach((values, index) => {
      const lines = Math.max(1, ...columns.map((column, at) => typeof values[at] === "string" && (column.kind ?? "text") === "text" ? linesOf(values[at], widths[at] - 3) : 1));
      addRow((row) => columns.map((column, at) => {
        const kind = column.kind ?? "text";
        return cell(at, row, stored(values[at] ?? null, kind), cellStyle(kind, index % 2 ? "stripe" : "plain"));
      }).join(""), Math.min(400, 5 + lines * 13));
    });
    if (!sheet.rows.length) merged("Không có dữ liệu", named.empty, 24);
    else filter = `A${headRow}:${last}${headRow + sheet.rows.length}`;
    if (sheet.total && sheet.rows.length) {
      const { total } = sheet;
      addRow((row) => columns.map((column, at) => {
        const kind = column.kind ?? "text";
        const value = total[at] ?? null;
        // The total follows the filters, but only where it really is the sum of the rows above.
        const sums = typeof value === "number" && kind !== "percent" && sheet.rows.reduce((sum, values) => sum + (typeof values[at] === "number" ? values[at] : 0), 0) === value;
        const name = columnName(at);
        return cell(at, row, typeof value === "number" ? stored(value, kind) : value || null, cellStyle(typeof value === "number" ? kind : "text", "total"),
          sums ? `SUBTOTAL(109,${name}${headRow + 1}:${name}${headRow + sheet.rows.length})` : undefined);
      }).join(""), 22);
    }
  } else {
    let index = 0;
    for (const fact of sheet.facts) {
      if ("section" in fact) {
        if (index) addRow(() => "", 9);
        merged(fact.section, named.section, 22);
        index = 1;
        continue;
      }
      const surface: Surface = fact.strong ? "total" : "plain";
      const kind = fact.kind ?? "text";
      addRow((row) => cell(0, row, fact.label, cellStyle("text", surface)) + cell(1, row, stored(fact.value, kind), cellStyle(kind, surface)), fact.strong ? 22 : 19);
      index += 1;
    }
  }
  if (sheet.note) {
    addRow(() => "", 9);
    merged(sheet.note, named.note, 4 + linesOf(sheet.note, Math.max(20, totalWidth)) * 13);
  }

  const view = `<sheetView showGridLines="0"${active ? ' tabSelected="1"' : ""} workbookViewId="0">`
    + (headRow ? `<pane ySplit="${headRow}" topLeftCell="A${headRow + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${headRow + 1}" sqref="A${headRow + 1}"/>` : "")
    + `</sheetView>`;
  const xml = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + `<sheetPr><tabColor rgb="FF1B66D3"/><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${last}${rows.length}"/>`
    + `<sheetViews>${view}</sheetViews><sheetFormatPr defaultRowHeight="18"/>`
    + `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("")}</cols>`
    + `<sheetData>${rows.join("")}</sheetData>`
    + (filter ? `<autoFilter ref="${filter}"/>` : "")
    + (merges.length ? `<mergeCells count="${merges.length}">${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>` : "")
    + `<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>`
    + `<pageSetup paperSize="9" orientation="${totalWidth > 110 ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/>`
    + `<headerFooter><oddFooter>&amp;R&amp;9Trang &amp;P/&amp;N</oddFooter></headerFooter>`
    // Phone numbers are text on purpose: no green warning corners.
    + `<ignoredErrors><ignoredError sqref="A1:${last}${rows.length}" numberStoredAsText="1"/></ignoredErrors></worksheet>`;
  return { xml, headRow, filter };
}

// ---------------------------------------------------------------- File
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});
function crc32(data: Buffer) {
  let crc = 0xffffffff;
  for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(files: [string, string][]) {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [path, text] of files) {
    const name = Buffer.from(path);
    const data = Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${text}`);
    const packed = deflateRawSync(data);
    const info = Buffer.alloc(26);
    info.writeUInt16LE(20, 0);
    info.writeUInt16LE(8, 4);
    info.writeUInt16LE(0x21, 8); // 1 January 1980: files of the same data are identical
    info.writeUInt32LE(crc32(data), 10);
    info.writeUInt32LE(packed.length, 14);
    info.writeUInt32LE(data.length, 18);
    info.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    parts.push(Buffer.from("PK\u0003\u0004", "latin1"), info, name, packed);
    directory.push(Buffer.from("PK\u0001\u0002\u0014\u0000", "latin1"), info, tail, name);
    offset += 30 + name.length + packed.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write("PK\u0005\u0006", 0, "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, central, end]));
}

const sheetName = (name: string) => name.replace(/[[\]:*?/\\]/g, " ").slice(0, 31);

export function workbook({ about, sheets }: Workbook) {
  const strings = new Strings();
  const built = sheets.map((sheet, index) => sheetXml(sheet, about, strings, index === 0));
  const reference = (name: string) => `'${escapeXml(sheetName(name).replace(/'/g, "''"))}'`;
  const absolute = (range: string) => range.replace(/([A-Z]+)(\d+)/g, "$$$1$$$2");
  const names = built.flatMap((sheet, index) => [
    ...(sheet.filter ? [`<definedName name="_xlnm._FilterDatabase" localSheetId="${index}" hidden="1">${reference(sheets[index].name)}!${absolute(sheet.filter)}</definedName>`] : []),
    ...(sheet.headRow ? [`<definedName name="_xlnm.Print_Titles" localSheetId="${index}">${reference(sheets[index].name)}!$${sheet.headRow}:$${sheet.headRow}</definedName>`] : []),
  ]);
  const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packageTypes = "http://schemas.openxmlformats.org/package/2006";
  const main = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  return zip([
    ["[Content_Types].xml", `<Types xmlns="${packageTypes}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/xl/workbook.xml" ContentType="${main}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${main}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${main}.sharedStrings+xml"/>`
      + sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="${main}.worksheet+xml"/>`).join("") + `</Types>`],
    ["_rels/.rels", `<Relationships xmlns="${packageTypes}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${office}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>`
      + sheets.map((sheet, index) => `<sheet name="${escapeXml(sheetName(sheet.name))}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")
      + `</sheets>${names.length ? `<definedNames>${names.join("")}</definedNames>` : ""}</workbook>`],
    ["xl/_rels/workbook.xml.rels", `<Relationships xmlns="${packageTypes}/relationships">`
      + sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${office}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")
      + `<Relationship Id="rId${sheets.length + 1}" Type="${office}/styles" Target="styles.xml"/><Relationship Id="rId${sheets.length + 2}" Type="${office}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`],
    ["xl/styles.xml", stylesXml()],
    ["xl/sharedStrings.xml", strings.xml()],
    ...built.map((sheet, index): [string, string] => [`xl/worksheets/sheet${index + 1}.xml`, sheet.xml]),
  ]);
}

const exportClock = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const shortDate = (value: string) => value.split("-").reverse().join("/");

/** "01/12/2026 đến 31/12/2026", one day alone, or an open range. */
export function rangeText(from: string, to: string) {
  if (from && to) return from === to ? shortDate(from) : `${shortDate(from)} đến ${shortDate(to)}`;
  return from ? `từ ${shortDate(from)}` : to ? `đến ${shortDate(to)}` : "tất cả";
}

/** The lines under the title of every report. */
export function aboutLines(storeName: string, scope: string, now = new Date()) {
  return [`Cửa hàng: ${storeName}`, scope, `Xuất lúc ${exportClock.format(now)}`];
}
