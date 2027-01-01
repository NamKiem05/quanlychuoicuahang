import { createContext, useContext, useEffect, useEffectEvent, useState, type RefObject } from "react";
import { demoDishes, demoOrders, demoStages, todayOrders, todayRevenue, weekExpenses, weekFoodCost, weekRevenue, type DemoOrder } from "./mock-data";

/**
 * The demo shop at work: orders arrive, move on and are paid, and every figure follows from them. Screens read it with
 * useShop(); outside a provider they show the still shop of mock-data.ts.
 */
type Shop = { step: number; orders: DemoOrder[]; done: number; today: number; foodCost: number; sold: Record<string, number> };

const stillShop: Shop = {
  step: 0, orders: demoOrders, done: todayOrders, today: todayRevenue, foodCost: weekFoodCost,
  sold: Object.fromEntries(demoDishes.map(({ name, sold }) => [name, sold])),
};

const guests: Pick<DemoOrder, "customer" | "receive" | "items">[] = [
  { customer: "Chị Mai", receive: "Giao tận nơi", items: [["Phở bò", 1], ["Trà chanh", 1]] },
  { customer: "Anh Phúc", receive: "Khách tự đến lấy", items: [["Cơm gà", 2]] },
  { customer: "Cô Hạnh", receive: "Giao tận nơi", items: [["Bún thịt nướng", 1]] },
  { customer: "Anh Long", receive: "Giao tận nơi", items: [["Phở bò", 2]] },
  { customer: "Chị Vy", receive: "Khách tự đến lấy", items: [["Trà chanh", 2]] },
  { customer: "Anh Sơn", receive: "Giao tận nơi", items: [["Cơm gà", 1], ["Trà chanh", 1]] },
  { customer: "Chị Ngân", receive: "Khách tự đến lấy", items: [["Phở bò", 1]] },
];
const firstCode = 2049;
/** Two steps are one round. The day starts over before Sunday's bar outgrows the scale of the chart (6 million). */
const lastStep = 36;
/** What the food of a dish costs, as a share of its price; the week as a whole stays at the 36% of mock-data.ts. */
const foodShare = weekFoodCost / weekRevenue;

function advance(shop: Shop): Shop {
  if (shop.step === lastStep) return stillShop;
  const step = shop.step + 1;
  if (step % 2) {
    const number = (step - 1) / 2;
    const guest = guests[number % guests.length];
    const total = guest.items.reduce((sum, [name, count]) => sum + count * demoDishes.find((dish) => dish.name === name)!.price, 0);
    return { ...shop, step, orders: [{ ...guest, code: `#${firstCode + number}`, total, paid: true, time: shopClock(step), stage: 0 }, ...shop.orders] };
  }
  // The oldest order of each state moves on; the one handed over counts as revenue.
  const oldest = demoStages.map((_, stage) => shop.orders.findLast((order) => order.stage === stage));
  const paid = oldest[2];
  const sold = { ...shop.sold };
  for (const [name, count] of paid?.items ?? []) sold[name] += count;
  return {
    step, sold, done: shop.done + (paid ? 1 : 0), today: shop.today + (paid?.total ?? 0),
    foodCost: shop.foodCost + Math.round(((paid?.total ?? 0) * foodShare) / 1000) * 1000,
    orders: shop.orders.filter((order) => order !== paid).map((order) => (oldest.includes(order) ? { ...order, stage: order.stage + 1 } : order)),
  };
}

const shopClock = (step: number) => {
  const minutes = 11 * 60 + 47 + Math.floor(step / 2);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
};

export const ShopContext = createContext(stillShop);

export function useShop() {
  const shop = useContext(ShopContext);
  const week = weekRevenue - todayRevenue + shop.today;
  return {
    ...shop, week, profit: week - shop.foodCost - weekExpenses, clock: shopClock(shop.step),
    waiting: shop.orders.filter((order) => order.stage === 0).length,
  };
}

export const orderStatus = (order: DemoOrder) => order.stage === 2 && order.receive === "Khách tự đến lấy" ? "Chờ lấy" : demoStages[order.stage].status;

/** Calls `beat` every `pace` ms while `area` is on screen; the "Dừng hình động" button and reduced motion hold it still. */
export function useBeat(area: RefObject<HTMLElement | null>, pace: number, beat: () => void) {
  const onBeat = useEffectEvent(beat);
  useEffect(() => {
    const element = area.current;
    if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let seen = false;
    const observer = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; }, { rootMargin: "-15% 0px" });
    observer.observe(element);
    const timer = window.setInterval(() => { if (seen && !document.hidden && !element.closest("[data-still]") && getComputedStyle(element).visibility !== "hidden") onBeat(); }, pace);
    return () => { observer.disconnect(); window.clearInterval(timer); };
  }, [area, pace]);
}

/** The shop at work while `area` is on screen. */
export function useWorkingShop(area: RefObject<HTMLElement | null>) {
  const [shop, setShop] = useState(stillShop);
  useBeat(area, 2200, () => setShop(advance));
  return shop;
}
