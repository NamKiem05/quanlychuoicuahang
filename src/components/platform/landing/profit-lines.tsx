"use client";

import { useRef, useState, type PointerEvent } from "react";
import { Icon } from "../landing-icons";
import { useBeat } from "./live-shop";
import { demoExpenses, demoWeek, vnd, weekFoodCost, weekRevenue } from "./mock-data";
import { Money } from "./mock-screens";

/** Food is paid per dish sold, so it follows the sales of a day; the other costs fall evenly on the week. */
const costs: { name: string; amount: number; perDish: boolean }[] = [
  { name: "Giá vốn món", amount: weekFoodCost, perDish: true },
  ...demoExpenses.map(([name, amount]) => ({ name, amount, perDish: false })),
];
const all = costs.map(({ name }) => name);
/** Beats the finished sum stays on screen before the costs come off again. */
const rest = 4;

/** The scale of the chart in đồng. */
const top = 6_000_000;
const x = (index: number) => (index / (demoWeek.length - 1)) * 100;
const y = (amount: number) => 100 - (amount / top) * 100;
const points = (amounts: number[]) => amounts.map((amount, index) => `${x(index).toFixed(2)} ${y(amount).toFixed(2)}`).join("L");
const sales: number[] = demoWeek.map(([, amount]) => amount);

/** A week of sales and what is left of it: every cost pulls the green line down. Nothing is saved. */
export default function ProfitLines() {
  const root = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(all.length);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [day, setDay] = useState<number | null>(null);
  // The first tap hands the sum over to the visitor; reading a day holds it still.
  useBeat(root, 1700, () => { if (!picked && day === null) setStep((now) => (now + 1) % (all.length + rest)); });
  const taken = picked ?? all.slice(0, step);
  const left = weekRevenue - costs.reduce((sum, { name, amount }) => taken.includes(name) ? sum + amount : sum, 0);
  const kept = sales.map((sold) => costs.reduce((sum, { name, amount, perDish }) => taken.includes(name) ? sum - (perDish ? (sold / weekRevenue) * amount : amount / sales.length) : sum, sold));
  const done = taken.length === all.length;
  // A mouse reads the day under it; a finger taps a day to open it and once more to close it.
  const point = ({ currentTarget, clientX, type, pointerType }: PointerEvent<HTMLDivElement>) => {
    if (pointerType !== "mouse" && type !== "pointerdown") return;
    const { left: from, width } = currentTarget.getBoundingClientRect();
    const near = Math.min(sales.length - 1, Math.max(0, Math.round(((clientX - from) / width) * (sales.length - 1))));
    setDay(pointerType !== "mouse" && near === day ? null : near);
  };
  return <div className="ld-books"><div className="ld-pad"><div className="mk-pane ld-profit" ref={root} data-done={done}>
    <header>
      <p><span>{done ? "Lãi thật của bạn" : taken.length ? "Còn lại sau khi trừ" : "Chưa trừ khoản nào"}</span><strong><Money amount={left} down /></strong></p>
      <p><span>Tiền bán 7 ngày</span><b>{vnd(weekRevenue)}</b></p>
    </header>
    <div className="ld-lines" role="img" aria-label="Biểu đồ đường tiền bán và tiền còn lại trong 7 ngày">
      <p><span data-line="sales">Tiền bán</span><span data-line="kept">{done ? "Lãi thật" : "Còn lại"}</span></p>
      <div className="ld-plot" onPointerMove={point} onPointerDown={point} onPointerLeave={({ pointerType }) => { if (pointerType === "mouse") setDay(null); }}>
        {[6, 4, 2, 0].map((million) => <small key={million} style={{ top: `${y(million * 1_000_000)}%` }}>{million ? `${million} tr` : 0}</small>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <path className="ld-grid" d={[6, 4, 2, 0].map((million) => `M0 ${y(million * 1_000_000)}H100`).join("")} />
          <path className="ld-area-cost" d={`M${points(sales)}L100 100L0 100Z`} />
          <path className="ld-area-kept" d={`M${points(kept)}L100 100L0 100Z`} />
          <path data-line="sales" d={`M${points(sales)}`} />
          <path data-line="kept" d={`M${points(kept)}`} />
        </svg>
        {demoWeek.map(([name], index) => <span key={name} data-on={day === index || undefined} style={{ left: `${x(index)}%` }}>
          <i data-line="sales" style={{ top: `${y(sales[index])}%` }} /><i data-line="kept" style={{ top: `${y(kept[index])}%` }} /><small>{name}</small>
        </span>)}
        {day !== null && <div className="ld-day-tip" style={{ left: `${x(day)}%`, translate: `${-x(day)}% 0` }}>
          <b>{demoWeek[day][0]}</b><span data-line="sales">Tiền bán <b>{vnd(sales[day])}</b></span><span data-line="kept">{done ? "Lãi thật" : "Còn lại"} <b>{vnd(Math.round(kept[day] / 1000) * 1000)}</b></span>
        </div>}
      </div>
    </div>
    <div className="ld-costs" role="group" aria-label="Các khoản trừ vào tiền bán">
      {costs.map(({ name, amount }) => {
        const on = taken.includes(name);
        return <button key={name} type="button" role="checkbox" aria-checked={on} onClick={() => setPicked(on ? taken.filter((item) => item !== name) : [...taken, name])}>
          <i aria-hidden="true">{on && <Icon name="check" />}</i><span>{name}</span><b>{on ? "-" : ""}{vnd(amount)}</b>
        </button>;
      })}
      <p>Bấm từng khoản để trừ hoặc cộng lại.</p>
    </div>
  </div></div></div>;
}
