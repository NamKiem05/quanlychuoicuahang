"use client";

import { useState } from "react";
import DishArt from "./dish-art";
import { orderStatus } from "./live-shop";
import { demoDishes, demoOrders, demoStages, vnd, type DemoOrder } from "./mock-data";

function OrderCard({ order, moved, hint, onMove, onReject }: { order: DemoOrder; /** Has just come from the column before. */ moved?: boolean; /** The button to try first. */ hint?: boolean; onMove?: () => void; onReject?: () => void }) {
  const stage = demoStages[order.stage];
  const status = orderStatus(order);
  return <article className="mk-order" data-moved={moved || undefined}>
    <header><b>{order.code}</b><span className="mk-status" data-status={status}>{status}</span><time>{order.time}</time></header>
    <p><b>{order.customer}</b><span>{order.receive}</span></p>
    <ul>{order.items.map(([name, count]) => {
      const dish = demoDishes.find((item) => item.name === name);
      return <li key={name}>{dish && <DishArt name={dish.art} />}<span>{name}</span><b>x {count}</b></li>;
    })}</ul>
    <p className="mk-sum"><span>{order.paid ? "Đã thanh toán" : "Chưa thanh toán"}</span><b>{vnd(order.total)}</b></p>
    <div>
      {order.stage === 0 && (onReject ? <button type="button" className="mk-btn" data-tone="danger" onClick={onReject} aria-label={`Từ chối đơn ${order.code}`}>Từ chối</button> : <span className="mk-btn" data-tone="danger">Từ chối</span>)}
      {onMove ? <button type="button" className="mk-btn" data-tone="main" data-hint={hint || undefined} onClick={onMove} aria-label={`${stage.action} đơn ${order.code}`}>{stage.action}</button> : <span className="mk-btn" data-tone="main">{stage.action}</span>}
    </div>
  </article>;
}

/** The online order screen. `live`: its buttons move the orders, in this page only. */
export default function OrderBoard({ live = false }: { live?: boolean }) {
  const [orders, setOrders] = useState(demoOrders);
  const [message, setMessage] = useState("");
  const [moved, setMoved] = useState("");
  // Phones show one column at a time (landing.css); wide screens ignore this and show all three.
  const [shown, setShown] = useState(0);
  const move = (order: DemoOrder) => {
    // The moved order comes first in the next column: it is the newest there, and it stays in sight.
    setOrders((current) => {
      const rest = current.filter((item) => item !== order);
      return order.stage < 2 ? [{ ...order, stage: order.stage + 1 }, ...rest] : rest;
    });
    setMoved(order.code);
    setMessage(order.stage < 2 ? `Đơn ${order.code} chuyển sang ${demoStages[order.stage + 1].title}` : `Đơn ${order.code} đã hoàn tất`);
  };
  const reject = (order: DemoOrder) => {
    setOrders((current) => current.filter((item) => item !== order));
    setMessage(`Đã từ chối đơn ${order.code}`);
  };
  return <>
    <div className="mk-stages" role="group" aria-label="Trạng thái đơn">{demoStages.map(({ title }, stage) => {
      const count = orders.filter((order) => order.stage === stage).length;
      return <button key={title} type="button" aria-pressed={shown === stage} onClick={() => setShown(stage)}>{title.split(" / ")[0]}<b key={count}>{count}</b></button>;
    })}</div>
    <div className="mk-board">
      {demoStages.map(({ title, note }, stage) => {
        const mine = orders.filter((order) => order.stage === stage);
        return <section key={title} data-stage={stage} data-shown={shown === stage}>
          <div className="mk-board-head"><b>{title}</b><i>{mine.length}</i><small>{note}</small></div>
          {mine.map((order, index) => <OrderCard key={order.code} order={order} moved={moved === order.code} hint={live && orders === demoOrders && stage === 0 && index === 0} onMove={live ? () => move(order) : undefined} onReject={live ? () => reject(order) : undefined} />)}
          {!mine.length && <p className="mk-empty">Không có đơn.</p>}
        </section>;
      })}
    </div>
    {live && <p className="mk-hint"><span role="status">{message || "Bấm Xác nhận để đưa đơn đi tiếp."}</span>
      {orders !== demoOrders && <button type="button" onClick={() => { setOrders(demoOrders); setMessage(""); setMoved(""); setShown(0); }}>Làm lại từ đầu</button>}</p>}
  </>;
}
