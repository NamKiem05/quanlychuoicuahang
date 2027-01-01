import { ScrollTrigger } from "gsap/ScrollTrigger";

type Stop = { from: number; to: number; x: number; /** Place on the page, or on the screen while the story is pinned. */ y: number; pinned: boolean };

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (low: number, high: number, value: number) => Math.min(high, Math.max(low, value));

/** Distance from the top of `until` (or the page), without the transforms that entrances put on a heading. */
function topOf(element: HTMLElement, until: Element | null) {
  let top = 0;
  for (let node: HTMLElement | null = element; node && node !== until; node = node.offsetParent as HTMLElement | null) top += node.offsetTop;
  return top;
}

/**
 * The spark of light: the scroll flies it in loops around the screen, and it rests in front of each heading while
 * that heading is being read. It is placed on the page, not on the screen, so at rest it scrolls with its heading
 * without trailing. Frames are drawn only while it moves.
 */
export function startScrollComet(comet: HTMLElement, headings: HTMLElement[]) {
  const head = comet.querySelector<HTMLElement>("b");
  const tail = [...comet.querySelectorAll<HTMLElement>("i")];
  if (!head) return () => {};
  let stops: Stop[] = [];
  let width = 0, height = 0, originX = 0, originY = 0;
  let x = 0, y = 0, frame = 0, last = 0;
  let placed = false;
  const trail = tail.map(() => ({ x: 0, y: 0 }));

  const measure = () => {
    width = document.documentElement.clientWidth;
    height = window.innerHeight;
    const end = Math.max(1, document.documentElement.scrollHeight - height);
    const origin = comet.getBoundingClientRect();
    originX = origin.left + window.scrollX;
    originY = origin.top + window.scrollY;
    const text = document.createRange();

    const all = headings.flatMap((heading, index): Stop[] => {
      text.selectNodeContents(heading);
      // A title that has changed sides (feature-chapters.tsx) is counted where it stands at first.
      const left = (text.getClientRects()[0] ?? heading.getBoundingClientRect()).left - (parseFloat(getComputedStyle(heading).translate) || 0);
      const place = { x: left - Math.min(30, left / 2), y: parseFloat(getComputedStyle(heading).lineHeight) / 2 };
      const pin = heading.closest<HTMLElement>(".ld-story-pin, .ld-relay-pin, .ld-chapters-pin"), section = pin?.parentElement;
      if (pin && section && getComputedStyle(pin).position === "sticky") {
        // Held still on the screen: its time is a part of the scroll through the section.
        const lead = parseFloat(getComputedStyle(section).paddingTop), pinTop = parseFloat(getComputedStyle(pin).top);
        const start = topOf(section, null) + lead, end = start - lead + section.offsetHeight - height;
        const held = { x: place.x, y: place.y + pinTop + topOf(heading, pin), pinned: true };
        const marks = section.querySelectorAll<HTMLElement>(".ld-turn-marks > i");
        if (marks.length) {
          // The step changes as a mark passes the middle of the screen (use-turns.ts). The first step has the title itself.
          const change = (mark: number) => topOf(marks[mark], null) - height / 2;
          const step = [...pin.querySelectorAll("h3")].indexOf(heading as HTMLHeadingElement);
          // On narrow pages the title is above the held part and scrolls past; the first step is then a stop too.
          const title = pin.querySelector("h2"), passing = title !== null && getComputedStyle(title).position === "absolute";
          if (step < 0 && passing) {
            const y = start + topOf(heading, pin) + place.y;
            return [{ x: place.x, y, pinned: false, from: y - height * 0.56, to: y - height * 0.38 }];
          }
          if (step === 0) return passing ? [{ ...held, from: start - pinTop, to: change(1) - 20 }] : [];
          return [{ ...held, from: step < 0 ? start - pinTop : change(step) + height * 0.22, to: step === marks.length - 1 ? end : change(Math.max(0, step) + 1) - 20 }];
        }
        // The two headings of the story change places: see its timeline in landing-motion.ts.
        const at = (part: number) => start - height * 0.6 + (section.offsetHeight - height * 0.4) * part;
        return [heading.closest(".ld-story-after") ? { ...held, from: at(0.66), to: end } : { ...held, from: start - pinTop, to: at(0.42) }];
      }
      const top = place.y + topOf(heading, null);
      const isLast = index === headings.length - 1;
      return [{ x: place.x, y: top, pinned: false, from: index ? Math.min(top - height * 0.56, isLast ? end - 30 : end) : 0, to: isLast ? end : Math.max(40, top - height * 0.38) }];
    });
    // Of two headings read together (a title and the first line under it, or two in one row) only the first is a stop.
    stops = [];
    for (const stop of all) {
      const before = stops[stops.length - 1];
      if (!before || before.pinned || stop.pinned || stop.y - before.y > height * 0.3) stops.push(stop);
    }
    // Headings close together share the way between them, so the spark always has room to fly.
    for (let index = 1; index < stops.length; index++) {
      const before = stops[index - 1], stop = stops[index];
      if (stop.from - before.to < 160) {
        const middle = (Math.max(before.from, before.to) + stop.from) / 2;
        before.to = Math.max(before.from, middle - 80);
        stop.from = Math.max(before.to + 1, middle + 80);
      }
      stop.to = Math.max(stop.from, stop.to);
    }
  };

  const onScreen = (stop: Stop, scroll: number) => (stop.pinned ? stop.y : stop.y - scroll);

  /** Where the spark belongs on the screen at this scroll position. */
  const target = (scroll: number) => {
    let index = stops.length - 1;
    while (index > 0 && stops[index].from > scroll) index--;
    const stop = stops[index], next = stops[index + 1];
    if (!next || scroll <= stop.to) return { x: stop.x, y: onScreen(stop, scroll), resting: !stop.pinned };
    const way = next.from - stop.to, t = (scroll - stop.to) / way;
    const size = Math.min(1, way / height);
    const reach = Math.max(0, width * 0.94 - Math.max(stop.x, next.x)) * size;
    // Up and over to the far side, then back underneath: it leaves and arrives in the direction its heading moves.
    return {
      x: clamp(8, width - 8, mix(stop.x, next.x, t * t * (3 - 2 * t)) + Math.sin(Math.PI * t) * reach),
      y: clamp(20, height - 20, mix(onScreen(stop, stop.to), onScreen(next, next.from), t) - Math.sin(2 * Math.PI * t) * height * 0.27 * size),
      resting: false,
    };
  };

  const draw = (now: number) => {
    const scroll = window.scrollY, step = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const to = target(scroll);
    const follow = placed ? 1 - Math.exp(-step * (to.resting ? 13 : 9)) : 1;
    // x and y are kept on the page. In flight the spark keeps its place on the screen and eases from there.
    const pageY = to.y + scroll;
    if (!to.resting && placed) y += scroll - drawnAt;
    drawnAt = scroll;
    x = mix(x, to.x, follow);
    y = mix(y, pageY, follow);
    if (!to.resting) y = clamp(scroll + 12, scroll + height - 12, y);
    let moving = Math.abs(x - to.x) + Math.abs(y - pageY) > 0.3;
    head.style.transform = `translate(${x - originX}px, ${y - originY}px)`;

    // The tail is a chain: every link eases after the one before it, so it bends along the way just flown.
    const ease = 1 - Math.exp(-step * 38);
    let fromX = x, fromY = y - scroll;
    trail.forEach((link, index) => {
      if (!placed) { link.x = fromX; link.y = fromY; }
      link.x = mix(link.x, fromX, ease);
      link.y = mix(link.y, fromY, ease);
      const dx = link.x - fromX, dy = link.y - fromY, length = Math.hypot(dx, dy);
      if (length > 0.3) moving = true;
      tail[index].style.transform = `translate(${fromX - originX}px, ${fromY + scroll - originY}px) rotate(${Math.atan2(dy, dx)}rad) scaleX(${length < 0.3 ? 0 : length + 0.6})`;
      fromX = link.x;
      fromY = link.y;
    });
    placed = true;
    frame = moving ? requestAnimationFrame(draw) : 0;
  };
  let drawnAt = window.scrollY;
  const wake = () => {
    if (frame || !stops.length) return;
    last = performance.now();
    frame = requestAnimationFrame(draw);
  };

  const trigger = ScrollTrigger.create({ start: 0, end: "max", onUpdate: wake, onRefresh: () => { measure(); wake(); } });
  measure();
  wake();
  comet.dataset.on = "";
  return () => {
    trigger.kill();
    cancelAnimationFrame(frame);
    delete comet.dataset.on;
  };
}
