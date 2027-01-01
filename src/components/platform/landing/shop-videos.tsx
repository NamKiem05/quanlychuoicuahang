"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "../landing-icons";

/** Clips: Mixkit Stock Video Free License (43055, 43941, 10428), cut and muted. */
const shops = [
  { clip: "kitchen", name: "Quán ăn", text: "Đơn vừa xác nhận, bếp thấy ngay món cần làm." },
  { clip: "coffee", name: "Quán cà phê", text: "Khách quét mã QR trên bàn rồi tự gọi món." },
  { clip: "juice", name: "Trà và nước ép", text: "Hết cam thì tắt món, khách không đặt nhầm." },
];

const calm = "(prefers-reduced-motion: reduce)";
const watchCalm = (changed: () => void) => {
  const query = window.matchMedia(calm);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

/** Clips load and play only on screen. The button also holds every other loop of the page still (data-still). */
export default function ShopVideos() {
  const root = useRef<HTMLElement>(null);
  const prefersCalm = useSyncExternalStore(watchCalm, () => window.matchMedia(calm).matches, () => false);
  const [choice, setChoice] = useState<boolean | null>(null);
  const still = choice ?? prefersCalm;

  useEffect(() => {
    const section = root.current;
    if (!section) return;
    section.closest("#platform-home")?.toggleAttribute("data-still", still);
    const clips = [...section.querySelectorAll("video")];
    if (still) { clips.forEach((clip) => clip.pause()); return; }
    const waiting = new Map<Element, number>();
    let scrolled = 0;
    const onScroll = () => { scrolled = performance.now(); };
    window.addEventListener("scroll", onScroll, { passive: true });
    // Starting a decoder costs a few frames, so a clip waits until the page rests, and the three start in turn.
    // A browser may refuse to start a clip (battery saver): the poster stays.
    const start = (clip: HTMLVideoElement, delay: number) => waiting.set(clip, window.setTimeout(() => {
      if (performance.now() - scrolled < 200) start(clip, 200);
      else clip.play().catch(() => {});
    }, delay));
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        const clip = target as HTMLVideoElement;
        window.clearTimeout(waiting.get(clip));
        if (!isIntersecting) { clip.pause(); continue; }
        start(clip, 200 + clips.indexOf(clip) * 450);
      }
    }, { threshold: 0.2 });
    clips.forEach((clip) => observer.observe(clip));
    return () => { window.removeEventListener("scroll", onScroll); observer.disconnect(); waiting.forEach((timer) => window.clearTimeout(timer)); };
  }, [still]);

  return <section className="ld-shops" ref={root} aria-labelledby="ld-shops-title">
    <div className="landing-container">
      <div className="ld-shops-head">
        <h2 id="ld-shops-title" data-lines>Bếp cứ nấu, đơn đã <span className="ld-accent">có chỗ lo.</span></h2>
        <button type="button" onClick={() => setChoice(!still)}><Icon name={still ? "play" : "pause"} size={18} />{still ? "Phát hình động" : "Dừng hình động"}</button>
      </div>
      <ul>{shops.map(({ clip, name, text }) => <li key={clip} data-reveal>
        <video src={`/landing/video-${clip}.mp4`} poster={`/landing/video-${clip}.webp`} width={640} height={640} muted loop playsInline preload="none" aria-hidden="true" tabIndex={-1} />
        <div><h3>{name}</h3><p>{text}</p></div>
      </li>)}</ul>
    </div>
  </section>;
}
