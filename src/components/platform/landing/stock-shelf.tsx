"use client";

import { useRef, useState } from "react";
import { Icon } from "../landing-icons";
import DishArt, { FoodPhoto } from "./dish-art";
import { useBeat } from "./live-shop";
import { demoStock, type DishArtName } from "./mock-data";

type Ingredient = (typeof demoStock)[number]["name"];
/** What a round of sales takes from the shelf; the shop writes these recipes once. */
const sales: { dish: string; art: DishArtName; count: number; uses: [Ingredient, number][] }[] = [
  { dish: "bún thịt nướng", art: "bun", count: 20, uses: [["Bún tươi", 3]] },
  { dish: "phở bò", art: "pho", count: 20, uses: [["Thịt bò", 1.6]] },
  { dish: "cơm gà", art: "rice", count: 15, uses: [["Thịt gà", 1.8], ["Gạo", 2.4]] },
];

type Shelf = { turn: number; sold: number; left: Record<string, number>; news: { art?: DishArtName; title: string; text: string } };
const unitOf = (name: string) => demoStock.find((item) => item.name === name)!.unit;
const amount = (name: string, value: number) => `${value.toLocaleString("vi-VN")} ${unitOf(name)}`;
const round = (value: number) => Math.round(value * 10) / 10;

const start: Shelf = {
  turn: 0, sold: 0, left: Object.fromEntries(demoStock.map(({ name, left }) => [name, left])),
  news: { art: "bun", title: "Vừa bán 20 bún thịt nướng", text: "Kho tự trừ 3 kg bún tươi" },
};

function restock(shelf: Shelf, name: string): Shelf {
  const item = demoStock.find((entry) => entry.name === name)!;
  const full = round(item.full * 0.9);
  return { ...shelf, left: { ...shelf.left, [name]: full }, news: { title: `Đã nhập thêm ${name.toLowerCase()}`, text: `Trong kho còn ${amount(name, full)}` } };
}

/** One beat of the shop: every third one refills what is lowest, the others sell a round of a dish. */
function advance(shelf: Shelf): Shelf {
  const next = { ...shelf, turn: shelf.turn + 1 };
  const lowest = demoStock.filter(({ name, low }) => shelf.left[name] < low).sort((a, b) => shelf.left[a.name] / a.low - shelf.left[b.name] / b.low)[0];
  if (shelf.turn % 3 === 0 && lowest) return restock(next, lowest.name);
  const { dish, art, count, uses } = sales[shelf.sold % sales.length];
  const left = { ...shelf.left };
  for (const [name, used] of uses) left[name] = Math.max(0, round(left[name] - used));
  return { ...next, sold: shelf.sold + 1, left, news: { art, title: `Vừa bán ${count} ${dish}`, text: `Kho tự trừ ${uses.map(([name, used]) => `${amount(name, used)} ${name.toLowerCase()}`).join(", ")}` } };
}

/** The stock room: sales use up the ingredients, the tick on each bar is the minimum the shop set. Nothing is saved. */
export default function StockShelf() {
  const root = useRef<HTMLDivElement>(null);
  const [shelf, setShelf] = useState(start);
  useBeat(root, 2800, () => setShelf(advance));
  const low = demoStock.filter((item) => shelf.left[item.name] < item.low);
  return <div className="ld-stock" ref={root}>
    <div className="ld-pad"><div className="mk-pane ld-shelf">
      <header><b>Kho nguyên liệu</b><span data-low={low.length > 0}><Icon name={low.length ? "bell" : "check"} />{low.length ? `${low.length} nguyên liệu sắp hết` : "Kho đang đủ hàng"}</span></header>
      <ul>{demoStock.map(({ name, photo, low: least, full }) => {
        const left = shelf.left[name];
        const short = left < least;
        return <li key={name} data-low={short}>
          <FoodPhoto file={photo} />
          <div><b>{name}</b><strong>{amount(name, left)}</strong>
            <span className="ld-level" aria-hidden="true"><i style={{ transform: `scaleX(${left / full})` }} /><em style={{ left: `${(least / full) * 100}%` }} /></span>
            <small>Tối thiểu {amount(name, least)}</small>
            {short ? <button type="button" onClick={() => setShelf((current) => restock(current, name))} aria-label={`Nhập thêm ${name.toLowerCase()}`}>Nhập thêm</button> : <em>Còn đủ</em>}
          </div>
        </li>;
      })}</ul>
    </div></div>
    <p className="ld-stock-news" key={shelf.news.title + shelf.turn}>{shelf.news.art ? <DishArt name={shelf.news.art} /> : <i aria-hidden="true"><Icon name="box" /></i>}<span><b>{shelf.news.title}</b><small>{shelf.news.text}</small></span></p>
  </div>;
}
