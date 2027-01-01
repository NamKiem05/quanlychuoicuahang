/**
 * Demo figures of the product pictures on the public pages, always shown with "Dữ liệu minh họa".
 * One week of one made-up shop, so the pictures agree with each other: change a number here and check the sums.
 */
export const vnd = (amount: number) => `${amount.toLocaleString("vi-VN")}đ`;

export const demoDishes = [
  { name: "Phở bò", art: "pho", group: "Món chính", price: 55_000, sold: 142 },
  { name: "Trà chanh", art: "tea", group: "Đồ uống", price: 25_000, sold: 118 },
  { name: "Cơm gà", art: "rice", group: "Món chính", price: 49_000, sold: 97 },
  { name: "Bún thịt nướng", art: "bun", group: "Món chính", price: 48_000, sold: 76 },
] as const;
export type DishArtName = (typeof demoDishes)[number]["art"];

/** The three columns of the online order screen (/dashboard/online-orders), with the button that moves an order on. */
export const demoStages = [
  { title: "Đơn mới", note: "Xác nhận hoặc từ chối", status: "Chờ xác nhận", action: "Xác nhận" },
  { title: "Đang làm", note: "Đã nhận, đang chuẩn bị", status: "Đang chuẩn bị", action: "Món đã xong" },
  { title: "Chờ giao / chờ lấy", note: "Xong, chờ trao cho khách", status: "Chờ giao", action: "Hoàn tất" },
] as const;

export type DemoOrder = { code: string; customer: string; receive: "Giao tận nơi" | "Khách tự đến lấy"; items: [name: string, count: number][]; total: number; paid: boolean; time: string; stage: number };
export const demoOrders: DemoOrder[] = [
  { code: "#2048", customer: "Chị Hà", receive: "Giao tận nơi", items: [["Phở bò", 2]], total: 110_000, paid: true, time: "11:46", stage: 0 },
  { code: "#2047", customer: "Anh Tú", receive: "Khách tự đến lấy", items: [["Cơm gà", 1], ["Trà chanh", 1]], total: 74_000, paid: false, time: "11:44", stage: 0 },
  { code: "#2046", customer: "Anh Nam", receive: "Khách tự đến lấy", items: [["Bún thịt nướng", 2], ["Trà chanh", 1]], total: 121_000, paid: true, time: "11:38", stage: 1 },
  { code: "#2045", customer: "Cô Lan", receive: "Giao tận nơi", items: [["Phở bò", 1]], total: 55_000, paid: false, time: "11:35", stage: 1 },
  { code: "#2044", customer: "Anh Minh", receive: "Giao tận nơi", items: [["Cơm gà", 3]], total: 147_000, paid: true, time: "11:21", stage: 2 },
  { code: "#2043", customer: "Chị Thu", receive: "Khách tự đến lấy", items: [["Phở bò", 2], ["Trà chanh", 2]], total: 160_000, paid: true, time: "11:18", stage: 2 },
];

/** The order list of the day: the open orders above and the last finished one, with the phone of each guest. */
export const demoHistory = [
  ...demoOrders.map((order) => ({ ...order, done: false })),
  { code: "#2042", customer: "Anh Khoa", receive: "Khách tự đến lấy", items: [["Trà chanh", 2]], total: 50_000, paid: true, time: "11:10", stage: 2, done: true } satisfies DemoOrder & { done: boolean },
];

/** Revenue of each day, Monday to Sunday; the week is their sum. Sunday is "today". */
export const demoWeek = [
  ["T2", 2_900_000], ["T3", 3_100_000], ["T4", 2_700_000], ["T5", 3_400_000], ["T6", 3_900_000], ["T7", 5_200_000], ["CN", 4_280_000],
] as const;
export const weekRevenue = demoWeek.reduce((sum, [, amount]) => sum + amount, 0);
export const todayRevenue = demoWeek[6][1];
export const todayOrders = 46;
export const todayPayments = { transfer: 2_610_000, cash: 1_670_000 };
/** Money taken in each hour of the day, from 9:00; together they are todayRevenue. */
export const firstHour = 9;
export const todayHours = [90_000, 160_000, 620_000, 780_000, 310_000, 120_000, 110_000, 150_000, 380_000, 640_000, 560_000, 270_000, 90_000];

export const weekFoodCost = 9_170_000;
export const demoExpenses = [["Lương nhân viên", 4_200_000], ["Mặt bằng", 2_500_000], ["Điện, nước", 850_000], ["Khác", 600_000]] as const;
export const weekExpenses = demoExpenses.reduce((sum, [, amount]) => sum + amount, 0);
export const weekProfit = weekRevenue - weekFoodCost - weekExpenses;

/** `low`: the shop is warned below this amount; `full`: what the bar treats as a full shelf. */
export const demoStock = [
  { name: "Bún tươi", photo: "stock-bun", group: "Bún, phở", left: 4.5, unit: "kg", low: 5, full: 20 },
  { name: "Thịt bò", photo: "stock-beef", group: "Thịt", left: 8.2, unit: "kg", low: 3, full: 12 },
  { name: "Thịt gà", photo: "stock-chicken", group: "Thịt", left: 3.6, unit: "kg", low: 4, full: 10 },
  { name: "Gạo", photo: "stock-rice", group: "Đồ khô", left: 18, unit: "kg", low: 10, full: 25 },
] as const;

export const demoCustomers = [
  { name: "Chị Hà", phone: "0903 ••• 118", orders: 12, spent: 1_240_000, last: "Hôm nay" },
  { name: "Anh Tú", phone: "0987 ••• 402", orders: 8, spent: 765_000, last: "Hôm nay" },
  { name: "Cô Lan", phone: "0912 ••• 755", orders: 5, spent: 430_000, last: "Hôm nay" },
  { name: "Anh Khoa", phone: "0938 ••• 264", orders: 4, spent: 388_000, last: "3 ngày trước" },
  { name: "Chị Thu", phone: "0942 ••• 889", orders: 4, spent: 352_000, last: "Hôm nay" },
  { name: "Anh Minh", phone: "0976 ••• 551", orders: 3, spent: 294_000, last: "Hôm nay" },
];
