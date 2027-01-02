// Tests for src/lib/xlsx.ts: the files are read back with the library the app uses for imports.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { test } from "node:test";
import readXlsxFile from "read-excel-file/node";
import { aboutLines, rangeText, sheetCsvRows, workbook } from "../src/lib/xlsx.ts";

const about = aboutLines("Food & Drink <1>", "Kỳ báo cáo: 29/11/2026 đến 28/12/2026", new Date("2027-01-02T12:00:00Z"));
const read = async (file, number) => (await readXlsxFile(Buffer.from(file)))[number - 1].data.map((row) => row.map((value) => value instanceof Date ? value.toISOString() : value));
/** The text of one file inside the package. */
function part(file, path) {
  const data = Buffer.from(file);
  const at = data.indexOf(path) - 30;
  const start = at + 30 + data.readUInt16LE(at + 26);
  return inflateRawSync(data.subarray(start, start + data.readUInt32LE(at + 18))).toString();
}
const daily = {
  name: "Theo ngày", title: "Doanh thu theo ngày",
  columns: [{ label: "Ngày", kind: "date" }, { label: "Lúc", kind: "datetime" }, { label: "Món" }, { label: "Số điện thoại", kind: "center" }, { label: "Tiền", kind: "money" }],
  rows: [["2026-12-27", "2026-12-26T18:30:00Z", "=HYPERLINK(1)", "0912345678", 150000], ["2026-12-28", "hỏng", "Phở & bún <tái>\u0001", null, -20000]],
  total: ["Tổng", "", "", "", 130000],
};

test("values come back as they were: dates, amounts, text with leading zeros", async () => {
  const rows = await read(workbook({ about, sheets: [daily] }), 1);
  assert.equal(rows[0][0], "Doanh thu theo ngày");
  assert.equal(rows[1][0], "Cửa hàng: Food & Drink <1>");
  const head = rows.findIndex((row) => row[0] === "Ngày");
  assert.deepEqual(rows[head + 1], ["2026-12-27T00:00:00.000Z", "2026-12-27T01:30:00.000Z", "=HYPERLINK(1)", "0912345678", 150000]);
  assert.deepEqual(rows[head + 2], ["2026-12-28T00:00:00.000Z", "hỏng", "Phở & bún <tái>", null, -20000]);
  assert.deepEqual(rows[head + 3], ["Tổng", null, null, null, 130000]);
});

test("only the total is a formula, and only when it is the sum of its column", () => {
  const formulas = (sheet) => part(workbook({ about, sheets: [sheet] }), "xl/worksheets/sheet1.xml").match(/<f>.*?<\/f>/g);
  assert.deepEqual(formulas(daily), ["<f>SUBTOTAL(109,E7:E8)</f>"]);
  assert.equal(formulas({ ...daily, total: ["Tổng", "", "", "", 999] }), null);
});

test("an empty table says so and has no filter", async () => {
  const file = workbook({ about, sheets: [{ ...daily, rows: [] }] });
  assert.ok((await read(file, 1)).some((row) => row[0] === "Không có dữ liệu"));
  assert.doesNotMatch(part(file, "xl/worksheets/sheet1.xml"), /autoFilter/);
});

test("CSV keeps units in the labels and raw values", () => {
  assert.deepEqual(sheetCsvRows(daily).header, ["Ngày", "Lúc", "Món", "Số điện thoại", "Tiền (VND)"]);
  assert.deepEqual(sheetCsvRows(daily).rows.at(-1), daily.total);
  const facts = sheetCsvRows({ name: "a", title: "a", facts: [{ section: "b" }, { label: "Biên", value: 71, kind: "percent" }] }, ["Cửa hàng: X"]);
  assert.deepEqual(facts.rows, [["Cửa hàng", "X"], ["Biên (%)", 71]]);
});

test("range text", () => {
  assert.deepEqual([rangeText("2026-12-01", "2026-12-31"), rangeText("2026-12-01", "2026-12-01"), rangeText("", "2026-12-01"), rangeText("", "")],
    ["01/12/2026 đến 31/12/2026", "01/12/2026", "đến 01/12/2026", "tất cả"]);
});

test("a full report is built", async () => {
  const facts = [{ section: "Doanh thu" }, { label: "Số đơn hợp lệ", value: 11, kind: "number" }, { label: "Tiền món đã bán", value: 659000, kind: "money" }, { label: "Giảm giá quán chịu", value: -0, kind: "deduction" },
    { label: "Doanh thu ghi nhận", value: 659000, kind: "money", strong: true }, { section: "Lợi nhuận" }, { label: "Giá vốn hàng bán", value: -191000, kind: "deduction" }, { label: "Lợi nhuận gộp", value: 468000, kind: "money", strong: true },
    { label: "Biên lợi nhuận gộp", value: 71, kind: "percent" }, { label: "Chi phí vận hành", value: -5000000, kind: "deduction" }, { label: "Lợi nhuận ròng ước tính", value: -4532000, kind: "money", strong: true },
    { label: "Biên lợi nhuận ròng", value: -687.7, kind: "percent" }, { section: "Thông tin thêm" }, { label: "GrowDesk tài trợ giảm giá (đã tính trong doanh thu)", value: 0, kind: "money" }];
  const orders = Array.from({ length: 60 }, (_, index) => [`MO-20261228-${1000 + index}`, `2026-12-${String(1 + (index % 28)).padStart(2, "0")}T05:${String(index % 60).padStart(2, "0")}:00Z`, index % 7 ? "Nguyễn Thị Minh Khai" : "Công ty trách nhiệm hữu hạn Dịch vụ Ăn uống Hoa Sen Việt Nam chi nhánh Quận 1", "0912345678",
    ["Hoàn tất", "Đã hủy", "Đang chuẩn bị"][index % 3], "Chuyển khoản QR", 45000 + index * 13000]);
  const file = workbook({ about, sheets: [
    { name: "Tổng hợp", title: "Báo cáo lợi nhuận", note: "Doanh thu tính theo ngày đơn hoàn tất và đã thanh toán (giờ Việt Nam). Hoàn tiền tính vào ngày ghi nhận hoàn tiền.", facts },
    { name: "Đơn hàng", title: "Danh sách đơn hàng", columns: [{ label: "Mã đơn" }, { label: "Ngày đặt", kind: "datetime" }, { label: "Khách hàng" }, { label: "Số điện thoại", kind: "center" }, { label: "Trạng thái", kind: "center" }, { label: "Phương thức thanh toán" }, { label: "Tổng tiền", kind: "money" }],
      rows: orders, total: ["Tổng", "", "", "", "", "", orders.reduce((sum, row) => sum + row[6], 0)] },
    { ...daily, rows: [] },
  ] });
  assert.equal((await read(file, 2)).length, 67);
  if (process.env.XLSX_SAMPLE) writeFileSync(process.env.XLSX_SAMPLE, file);
});
