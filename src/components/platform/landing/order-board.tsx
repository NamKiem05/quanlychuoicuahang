"use client";

import { useState } from "react";
import { orderStatus } from "./live-shop";
import { demoOrders, demoStages, vnd, type DemoOrder } from "./mock-data";

function OrderCard({ order, onMove, onReject }: { order: DemoOrder; onMove?: () => void; onReject?: () => void }) {
  const stage = demoStages[order.stage];
  const status = orderStatus(order);
  return <article className="mk-order">
    <header><b>{order.code}</b><span className="mk-status" data-status={status}>{status}</span><time>{order.time}</time></header>
    <p><b>{order.customer}</b><span>{order.receive}</span></p>
    <ul>{order.items.map(([name, count]) => <li key={name}>{name} <b>x {count}</b></li>)}</ul>
    <p className="mk-sum"><span>{order.paid ? "Đã thanh toán" : "Chưa thanh toán"}</span><b>{vnd(order.total)}</b></p>
    <div>
      {order.stage === 0 && (onReject ? <button type="button" className="mk-btn" data-tone="danger" onClick={onReject} aria-label={`Từ chối đơn ${order.code}`}>Từ chối</button> : <span className="mk-btn" data-tone="danger">Từ chối</span>)}
      {onMove ? <button type="button" className="mk-btn" data-tone="main" onClick={onMove} aria-label={`${stage.action} đơn ${order.code}`}>{stage.action}</button> : <span className="mk-btn" data-tone="main">{stage.action}</span>}
    </div>
  </article>;
}

/** The online order screen. `live`: its buttons move the orders, in this page only. */
export default function OrderBoard({ live = false }: { live?: boolean }) {
  const [orders, setOrders] = useState(demoOrders);
  const [message, setMessage] = useState("");
  // Phones show one column at a time (landing.css); wide screens ignore this and show all three.
  const [shown, setShown] = useState(0);
  const move = (order: DemoOrder) => {
    // The moved order joins the end of the next column, as the newest arrival there.
    setOrders((current) => {
      const rest = current.filter((item) => item !== order);
      return order.stage < 2 ? [...rest, { ...order, stage: order.stage + 1 }] : rest;
    });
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
        return <section key={title} data-shown={shown === stage}>
          <div className="mk-board-head"><b>{title}</b><i>{mine.length}</i><small>{note}</small></div>
          {mine.map((order) => <OrderCard key={order.code} order={order} onMove={live ? () => move(order) : undefined} onReject={live ? () => reject(order) : undefined} />)}
          {!mine.length && <p className="mk-empty">Không có đơn.</p>}
        </section>;
      })}
    </div>
    {live && <p className="mk-hint"><span role="status">{message || "Bấm Xác nhận để đưa đơn đi tiếp."}</span>
      {orders !== demoOrders && <button type="button" onClick={() => { setOrders(demoOrders); setMessage(""); setShown(0); }}>Làm lại từ đầu</button>}</p>}
  </>;
}
