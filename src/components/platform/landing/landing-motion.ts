import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";

/**
 * Motion of the homepage, loaded after the page is on screen (landing-interactions.tsx) and never with reduced
 * motion. Everything here animates transform and opacity; loops stop with the section that holds them.
 * The hero is moved by monitor-scene.ts, or by CSS where there is no WebGL.
 */
export function startLandingMotion(root: HTMLElement) {
  gsap.registerPlugin(ScrollTrigger, SplitText);
  const all = <T extends Element = HTMLElement>(selector: string) => gsap.utils.toArray<T>(selector, root);
  const below = (element: Element) => element.getBoundingClientRect().top > window.innerHeight * 0.92;
  const media = gsap.matchMedia(root);
  // Opening a question or changing a picture moves what is below it: measure again once the page is still.
  const measure = gsap.delayedCall(0.25, () => ScrollTrigger.refresh()).pause();
  const resize = new ResizeObserver(() => measure.restart(true));
  resize.observe(root);

  media.add({ wide: "(min-width: 901px)", any: "all" }, (context) => {
    const { wide } = context.conditions as { wide: boolean };

    // Slow loops (drifting parts of the CSS hero) run only while their section is on screen.
    for (const section of all(".ld-hero, .ld-closing")) {
      ScrollTrigger.create({ trigger: section, start: "top bottom", end: "bottom top", onToggle: ({ isActive }) => section.toggleAttribute("data-away", !isActive) });
    }

    // Story: scattered messages fly to their place on the board and become orders. Same media query as the CSS.
    const story = root.querySelector<HTMLElement>(".ld-story");
    if (story && window.matchMedia("(min-height: 600px)").matches) {
      const cards = all(".ld-board li");
      const timeline = gsap.timeline({ defaults: { ease: "power2.inOut" }, scrollTrigger: { trigger: story, start: "top 60%", end: "bottom bottom", scrub: 0.7, invalidateOnRefresh: true } });
      cards.forEach((card, index) => {
        const [aside, down] = ((wide ? card.dataset.at : card.dataset.near) ?? "0,0").split(",").map(Number);
        const at = 0.34 + index * 0.045;
        timeline
          .fromTo(card, { opacity: 0, scale: 0.8, xPercent: aside, yPercent: down + 40, rotation: Number(card.dataset.turn) }, { opacity: 1, scale: 1, yPercent: down, duration: 0.1, ease: "power2.out" }, 0.02 + index * 0.025)
          .to(card, { xPercent: 0, yPercent: 0, rotation: 0, duration: 0.26 }, at)
          .to(card.querySelector(".ld-message"), { opacity: 0, duration: 0.09, ease: "none" }, at + 0.13)
          .fromTo(card.querySelector(".ld-ticket"), { opacity: 0 }, { opacity: 1, duration: 0.09, ease: "none" }, at + 0.11);
      });
      timeline
        .fromTo(".ld-notebook", { opacity: 0, y: 60 }, { opacity: 1, y: 0, duration: 0.12, ease: "power2.out" }, 0)
        .to(".ld-notebook", { opacity: 0, y: 110, rotation: -12, duration: 0.14, ease: "power2.in" }, 0.34)
        .fromTo(".ld-board-frame", { opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1, duration: 0.2 }, 0.42)
        .fromTo(".ld-tablet", { rotationX: 0, rotationY: 0, rotation: 0 }, { rotationX: wide ? 15 : 9, rotationY: wide ? -17 : -9, rotation: wide ? 3.5 : 2, duration: 0.34 }, 0.46)
        .to(".ld-story-before", { autoAlpha: 0, y: -36, duration: 0.1 }, 0.4)
        .fromTo(".ld-story-after", { autoAlpha: 0, y: 36 }, { autoAlpha: 1, y: 0, duration: 0.12 }, 0.45)
        .to({}, { duration: 0.12 });
    }

    for (const stage of all("[data-rise]")) {
      gsap.fromTo(stage, { y: 80, scale: 0.95 }, { y: 0, scale: 1, ease: "none", scrollTrigger: { trigger: stage, start: "top bottom", end: "top 40%", scrub: 0.5 } });
    }
    // The light beside the features reaches as far down as the middle of the screen; each lamp comes on as it passes.
    const thread = root.querySelector(".ld-thread");
    if (thread) {
      gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: { trigger: thread, start: "top center", end: "bottom center", scrub: 0.3 } })
        .fromTo(".ld-thread i", { scaleY: 0 }, { scaleY: 1 }, 0)
        .fromTo(".ld-thread span", { yPercent: 0 }, { yPercent: 100 }, 0)
        .fromTo(".ld-thread span", { opacity: 0 }, { opacity: 1, duration: 0.01 }, 0);
      for (const copy of all(".ld-chapter-copy")) {
        copy.dataset.lit = "false";
        ScrollTrigger.create({ trigger: copy, start: wide ? "center center" : "top center", end: "max", onToggle: ({ isActive }) => { copy.dataset.lit = String(isActive); } });
      }
    }
    // The spark crosses the screen once over the whole page. Its tail grows with speed and points back the way it came.
    const comet = root.querySelector(".ld-comet");
    if (comet) {
      const tail = gsap.quickTo(".ld-comet i", "scaleY", { duration: 0.35, ease: "power2.out" });
      let way = 1;
      gsap.to(comet, { autoAlpha: 1, duration: 0.8 });
      gsap.fromTo(".ld-comet > div", { yPercent: 0 }, { yPercent: 100, ease: "none", scrollTrigger: {
        start: 0, end: "max", scrub: 0.25,
        onUpdate: (self) => { way = self.direction; tail(way * gsap.utils.clamp(0.3, 1, Math.abs(self.getVelocity()) / 2600)); },
        onScrubComplete: () => { tail(way * 0.22); },
      } });
    }
    // Light runs along the four steps as they are read.
    gsap.fromTo(".ld-steps ol", { "--lit": 0 }, { "--lit": 1, ease: "none", scrollTrigger: { trigger: ".ld-steps ol", start: "top 82%", end: wide ? "top 50%" : "bottom 70%", scrub: 0.6 } });
    const phone = root.querySelector(".ld-closing-phone");
    if (phone) gsap.fromTo(phone, { rotationY: -38, rotationX: 14 }, { rotationY: -14, rotationX: 4, ease: "none", scrollTrigger: { trigger: ".ld-closing", start: "top bottom", end: "bottom bottom", scrub: 0.8 } });
  });

  // Entrances play once, and only for what is still below the screen when this file arrives. They watch the
  // element itself, not a measured position, so nothing can stay hidden when the page changes height.
  media.add("all", () => {
    const entrances = new Map<Element, () => void>();
    const observer = new IntersectionObserver((entries) => {
      const seen = entries.filter((entry) => entry.isIntersecting).map((entry) => entry.target);
      const blocks = seen.filter((element) => element.matches("[data-reveal]"));
      if (blocks.length) gsap.to(blocks, { opacity: 1, y: 0, duration: 0.9, ease: "expo.out", stagger: 0.08, clearProps: "opacity,transform" });
      for (const element of seen) {
        observer.unobserve(element);
        entrances.get(element)?.();
      }
    }, { rootMargin: "0px 0px -10% 0px" });
    const enter = (element: Element, play?: () => void) => {
      if (play) entrances.set(element, play);
      observer.observe(element);
    };

    const blocks = all("[data-reveal]").filter(below);
    gsap.set(blocks, { opacity: 0, y: 34 });
    blocks.forEach((block) => enter(block));

    for (const heading of all("[data-lines]").filter(below)) {
      gsap.set(heading, { opacity: 0 });
      enter(heading, () => {
        gsap.set(heading, { clearProps: "opacity" });
        const split = SplitText.create(heading, { type: "lines", mask: "lines", linesClass: "ld-split" });
        gsap.from(split.lines, { yPercent: 105, duration: 1, ease: "expo.out", stagger: 0.1, onComplete: () => { split.revert(); } });
      });
    }

    // Charts and figures: .mk-draw waits until seen, numbers count up to the value already in the page.
    for (const chart of all(".mk-draw").filter(below)) {
      chart.dataset.draw = "wait";
      enter(chart, () => { chart.dataset.draw = "play"; });
    }
    // The hero and the profit bar run their own figures (Money).
    for (const figure of all(".mk-num[data-count]").filter((element) => below(element) && !element.closest(".ld-hero, .ld-profit"))) {
      const target = Number(figure.dataset.count);
      const final = figure.textContent ?? "";
      const unit = figure.dataset.unit ?? "đ";
      const step = target >= 10_000 ? 1_000 : 1;
      const counter = { value: 0 };
      enter(figure, () => gsap.to(counter, {
        value: target, duration: 1.3, ease: "expo.out",
        onUpdate: () => { figure.textContent = `${(Math.round(counter.value / step) * step).toLocaleString("vi-VN")}${unit}`; },
        onComplete: () => { figure.textContent = final; },
      }));
    }
    return () => {
      observer.disconnect();
      for (const chart of all(".mk-draw")) delete chart.dataset.draw;
    };
  });

  return () => { resize.disconnect(); measure.kill(); media.revert(); };
}
