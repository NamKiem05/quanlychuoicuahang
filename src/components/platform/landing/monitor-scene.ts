import {
  BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, MathUtils, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, NoBlending, NoToneMapping, Object3D, Path, PerspectiveCamera, PlaneGeometry,
  PMREMGenerator, PointLight, Scene, ShaderMaterial, Shape, ShapeGeometry, SRGBColorSpace, TorusGeometry, WebGLRenderer, type Material,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { runWhileVisible } from "./device-support";

/**
 * Monitor, phone and stand of the hero, modelled here instead of loaded from a file. The two screens are the HTML of
 * the page: they lie under the canvas, which is cut open where a screen is and draws only its reflections there.
 * Every HTML part gets the matrix of its place in the scene (`pin`), so type stays sharp and selectable parts stay real.
 */
const monitor = { width: 3.2, height: 2, edge: 0.07 };
/** In the proportions of a real 6.3 inch phone: screen, black border, metal edge, thickness. */
const handset = { width: 0.84, height: 1.826, edge: 0.036, rim: 0.013, depth: 0.1, radius: 0.15 };
const { lerp, clamp, smootherstep } = MathUtils;
const settle = (value: number) => 1 - Math.pow(1 - clamp(value, 0, 1), 4);

function roundedRect<T extends Path>(path: T, width: number, height: number, radius: number) {
  const x = width / 2, y = height / 2;
  path.moveTo(-x + radius, -y);
  path.lineTo(x - radius, -y); path.quadraticCurveTo(x, -y, x, -y + radius);
  path.lineTo(x, y - radius); path.quadraticCurveTo(x, y, x - radius, y);
  path.lineTo(-x + radius, y); path.quadraticCurveTo(-x, y, -x, y - radius);
  path.lineTo(-x, -y + radius); path.quadraticCurveTo(-x, -y, -x + radius, -y);
  return path;
}

/** Rounded corners that start turning early and gently, as on a phone; `radius` is that of the circle they come closest to. */
function phoneOutline<T extends Path>(path: T, width: number, height: number, radius: number) {
  const x = width / 2, y = height / 2, reach = radius * 1.35, pull = reach * 0.245;
  path.moveTo(-x + reach, -y);
  path.lineTo(x - reach, -y); path.bezierCurveTo(x - pull, -y, x, -y + pull, x, -y + reach);
  path.lineTo(x, y - reach); path.bezierCurveTo(x, y - pull, x - pull, y, x - reach, y);
  path.lineTo(-x + reach, y); path.bezierCurveTo(-x + pull, y, -x, y - pull, -x, y - reach);
  path.lineTo(-x, -y + reach); path.bezierCurveTo(-x, -y + pull, -x + pull, -y, -x + reach, -y);
  return path;
}

/** Soft boxes of light in a dark room: what the metal and the glass reflect. */
function studio(renderer: WebGLRenderer) {
  const room = new Scene();
  const panel = (color: number, power: number, size: [number, number], at: [number, number, number]) => {
    const material = new MeshBasicMaterial({ color, side: DoubleSide });
    material.color.multiplyScalar(power);
    const mesh = new Mesh(new PlaneGeometry(...size), material);
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  const walls = new Mesh(new RoundedBoxGeometry(24, 24, 24, 1, 0.1), new MeshBasicMaterial({ color: 0x050b1a, side: DoubleSide }));
  room.add(walls);
  panel(0xeaf2ff, 9, [9, 2.4], [0, 9, 4]);
  panel(0xffffff, 7, [0.9, 9], [-9, 2, 5]);
  panel(0x2f7bff, 9, [2.4, 10], [9, 0, 3]);
  panel(0x1b55c9, 5, [12, 1.6], [0, -8, 6]);
  // What faces the reader reflects the wall behind them: a wide soft light with a darker middle.
  panel(0xb9cff5, 0.85, [22, 3.4], [0, 5.5, 10]);
  panel(0x5f86cc, 0.5, [22, 3], [0, -3.4, 10.5]);
  panel(0xdce8ff, 1.7, [2.2, 12], [-6.5, 0, 9.5]);
  panel(0x4b8dff, 2, [2, 12], [7, 0, 9.5]);
  const generator = new PMREMGenerator(renderer);
  const map = generator.fromScene(room, 0.025).texture;
  generator.dispose();
  room.traverse((item) => { if (item instanceof Mesh) { item.geometry.dispose(); (item.material as Material).dispose(); } });
  return map;
}

function glowTexture(stops: [number, string][]) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [at, color] of stops) gradient.addColorStop(at, color);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Cuts the canvas open and lays a moving streak of light on the glass (premultiplied). */
const glass = () => new ShaderMaterial({
  blending: NoBlending,
  uniforms: { turn: { value: 0 }, power: { value: 1 } },
  vertexShader: "varying vec2 at;void main(){at=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader: `varying vec2 at;uniform float turn,power;void main(){
    float d=at.x*.8+at.y*.55+turn*3.4;
    float streak=smoothstep(.0,.5,d)*smoothstep(1.05,.62,d)*.13+smoothstep(1.16,1.2,d)*smoothstep(1.4,1.32,d)*.08;
    float a=streak*power*smoothstep(-1.1,1.,at.y);gl_FragColor=vec4(vec3(.72,.85,1.)*a,a);}`,
});

export function startMonitorScene(hero: HTMLElement, fail: () => void) {
  const stage = hero.querySelector<HTMLElement>(".ld-stage")!;
  const canvas = hero.querySelector<HTMLCanvasElement>(".ld-stage-canvas")!;
  const copy = hero.querySelector<HTMLElement>(".ld-hero-copy")!;
  const screenElement = hero.querySelector<HTMLElement>(".ld-monitor-screen")!;
  const phoneElement = hero.querySelector<HTMLElement>(".ld-handset-screen")!;
  const cardElements = [...hero.querySelectorAll<HTMLElement>(".ld-float")];

  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = NoToneMapping;
  let ratio = Math.min(window.devicePixelRatio, 1.5);
  renderer.setPixelRatio(ratio);

  const scene = new Scene();
  scene.environment = studio(renderer);
  const camera = new PerspectiveCamera(26, 1, 0.1, 60);
  camera.position.z = 10;
  const visibleHeight = 2 * camera.position.z * Math.tan(MathUtils.degToRad(camera.fov / 2));

  const titanium = new MeshStandardMaterial({ color: 0xa3b0c8, metalness: 1, roughness: 0.27 });
  const chrome = new MeshStandardMaterial({ color: 0xa9b8d2, metalness: 1, roughness: 0.12 });
  const black = new MeshStandardMaterial({ color: 0x05080f, metalness: 0.4, roughness: 0.16 });
  const base = new MeshStandardMaterial({ color: 0x1a2a4a, metalness: 0.95, roughness: 0.22 });
  const rim = new MeshBasicMaterial({ color: 0x2f7bff });
  const add = (parent: Object3D, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  /** Metal shell, black inner frame and the open screen, for the monitor and the phone. */
  const device = (size: typeof monitor, depth: number, radius: number) => {
    const group = new Group();
    const outer = { width: size.width + size.edge * 2, height: size.height + size.edge * 2 };
    const shell = roundedRect(new Shape(), outer.width, outer.height, radius);
    shell.holes.push(roundedRect(new Path(), outer.width - size.edge * 0.9, outer.height - size.edge * 0.9, radius - size.edge * 0.45));
    add(group, new ExtrudeGeometry(shell, { depth, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 4, curveSegments: 16 }), chrome, 0, 0, -depth);
    const frame = roundedRect(new Shape(), outer.width - size.edge * 0.88, outer.height - size.edge * 0.88, radius - size.edge * 0.44);
    frame.holes.push(roundedRect(new Path(), size.width, size.height, Math.max(0.03, radius - size.edge)));
    add(group, new ShapeGeometry(frame, 16), black, 0, 0, 0.002);
    add(group, new RoundedBoxGeometry(outer.width - 0.01, outer.height - 0.01, depth * 0.8, 4, Math.min(0.03, depth / 3)), titanium, 0, 0, -depth * 0.62);
    const pane = glass();
    add(group, new ShapeGeometry(roundedRect(new Shape(), size.width, size.height, Math.max(0.03, radius - size.edge)), 16), pane, 0, 0, 0.004);
    return { group, pane };
  };

  /** The phone: one solid metal body with rounded edges, keys and antenna lines, black glass up to the edge, the open screen. */
  const telephone = () => {
    const group = new Group();
    const { width: w, height: h, edge, rim: metal, depth, radius } = handset;
    const outer = { width: w + edge * 2, height: h + edge * 2 };
    const bevel = 0.02;
    const body = new MeshStandardMaterial({ color: 0x9c9a96, metalness: 1, roughness: 0.34, envMapIntensity: 0.9 });
    const seam = new MeshStandardMaterial({ color: 0x4b4c50, metalness: 0.3, roughness: 0.7 });
    add(group, new ExtrudeGeometry(phoneOutline(new Shape(), outer.width - bevel * 2, outer.height - bevel * 2, radius - bevel), {
      depth: depth - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 8, curveSegments: 28,
    }), body, 0, 0, bevel - depth);
    const face = phoneOutline(new Shape(), outer.width - metal * 2, outer.height - metal * 2, radius - metal);
    face.holes.push(phoneOutline(new Path(), w, h, radius - edge));
    add(group, new ShapeGeometry(face, 28), black, 0, 0, 0.002);
    const side = outer.width / 2;
    const keyAt = (x: number, y: number, length: number) => add(group, new RoundedBoxGeometry(0.016, length, 0.036, 4, 0.007), body, x, y, -depth / 2);
    keyAt(-side, 0.53, 0.07); keyAt(-side, 0.36, 0.13); keyAt(-side, 0.19, 0.13); keyAt(side, 0.31, 0.21);
    for (const y of [-1, 1]) add(group, new RoundedBoxGeometry(outer.width + 0.0016, 0.011, depth - bevel * 2, 1, 0.0005), seam, 0, y * (outer.height / 2 - 0.2), -depth / 2);
    const pane = glass();
    add(group, new ShapeGeometry(phoneOutline(new Shape(), w, h, radius - edge), 28), pane, 0, 0, 0.004);
    return { group, pane };
  };

  const rig = new Group();
  scene.add(rig);
  const desk = device(monitor, 0.08, 0.09);
  rig.add(desk.group);
  const phone = telephone();
  rig.add(phone.group);
  // The shadow of the phone on the monitor behind it.
  const shade = add(rig, new PlaneGeometry(1.5, 2.5), new MeshBasicMaterial({
    map: glowTexture([[0, "#000000cc"], [0.55, "#00000080"], [1, "#00000000"]]), transparent: true, depthWrite: false,
  }), 0, 0, 0.012);

  // Stand: a bent plate of metal on a dark disc with a thin line of light.
  const stand = new Group();
  rig.add(stand);
  add(stand, new RoundedBoxGeometry(0.46, 1, 0.05, 4, 0.02), titanium, 0, -1.12, -0.2).rotation.x = 0.1;
  add(stand, new CylinderGeometry(0.16, 0.16, 0.1, 40), chrome, 0, -0.62, -0.13).rotation.x = Math.PI / 2;
  add(stand, new RoundedBoxGeometry(1.15, 0.045, 0.8, 5, 0.022), titanium, 0, -1.6, -0.12);
  add(stand, new CylinderGeometry(2.05, 2.12, 0.07, 96), base, 0, -1.665, 0);
  add(stand, new TorusGeometry(2.075, 0.006, 8, 160), rim, 0, -1.632, 0).rotation.x = Math.PI / 2;
  const flat = (texture: CanvasTexture, size: [number, number], y: number, z: number, opacity: number) => {
    const mesh = add(stand, new PlaneGeometry(...size), new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, opacity }), 0, y, z);
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  };
  const spill = flat(glowTexture([[0, "#4c93ffcc"], [0.45, "#1b66d355"], [1, "#1b66d300"]]), [3, 1.7], -1.625, 0.95, 0.75);
  flat(glowTexture([[0, "#000000dd"], [0.6, "#00000088"], [1, "#00000000"]]), [1.9, 1.3], -1.624, -0.1, 0.9);

  const key = new PointLight(0x5b9bff, 26, 14);
  key.position.set(-3.4, 1.8, 3.2);
  rig.add(key);

  const cards = cardElements.map((element, index) => ({ element, anchor: new Object3D(), phase: index * 1.7 }));
  cards.forEach(({ anchor }) => rig.add(anchor));
  /** Place beside the monitor at the start and at the end of the scroll: x, y, z, turn. */
  const places: Record<string, [number[], number[]]> = {
    order: [[0.95, 1.34, 0.3, -0.1], [1.72, 1.02, 0.35, -0.2]],
    revenue: [[-1.28, 1.3, 0.15, 0.12], [-1.98, 0.92, 0.35, 0.26]],
    profit: [[-1.4, -1.24, 0.75, 0.22], [-1.98, -0.74, 0.5, 0.28]],
    chart: [[2.6, 0.5, 0.3, -0.5], [-2.0, 0.1, 0.4, 0.27]],
  };

  let width = 0, height = 0, pixels = 1000, startScale = 1, endScale = 1;
  const local = new Matrix4(), world = new Matrix4(), view = new Matrix4();
  /** Gives an HTML element (px, origin at its corner) the matrix of a plane in the scene; `unit` = scene units per pixel. */
  const pin = (element: HTMLElement, object: Object3D, w: number, h: number, unit: number) => {
    local.set(unit, 0, 0, (-w * unit) / 2, 0, -unit, 0, (h * unit) / 2, 0, 0, 1, 0, 0, 0, 0, 1);
    world.multiplyMatrices(view, object.matrixWorld).multiply(local);
    const e = world.elements;
    e[2] = e[6] = e[14] = 0; e[8] = e[9] = e[11] = 0; e[10] = 1;
    const q = e[15];
    element.style.transform = `matrix3d(${e.map((value, index) => (index === 10 ? 1 : value / q).toFixed(7)).join(",")})`;
  };

  const sizes = new Map<HTMLElement, [number, number]>();
  const fit = () => {
    width = stage.clientWidth;
    height = stage.clientHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    const visibleWidth = visibleHeight * camera.aspect;
    startScale = Math.min((visibleWidth * 0.5) / 3.3, (visibleHeight * 0.76) / 3.3);
    endScale = Math.min((visibleWidth * 0.66) / 3.3, (visibleHeight * 0.86) / 2.1);
    // The screen is laid out at the size it has when it faces the reader, so its type is sharp there; never
    // narrower than the desktop layout of the dashboard (mock.css folds the menu away below 1010px).
    pixels = Math.max(1100, Math.round((monitor.width * endScale * height) / visibleHeight));
    screenElement.style.width = `${pixels}px`;
    screenElement.style.height = `${Math.round((pixels * monitor.height) / monitor.width)}px`;
    const phoneWidth = Math.round((pixels * handset.width) / monitor.width);
    phoneElement.style.width = `${phoneWidth}px`;
    phoneElement.style.height = `${Math.round((phoneWidth * handset.height) / handset.width)}px`;
    phoneElement.style.fontSize = `${phoneWidth / 33}px`;
    cards.forEach(({ element }) => sizes.set(element, [element.offsetWidth, element.offsetHeight]));
  };

  const pointer = { x: 0, y: 0, atX: 0, atY: 0 };
  const follow = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    pointer.x = event.clientX / window.innerWidth - 0.5;
    pointer.y = event.clientY / window.innerHeight - 0.5;
  };
  window.addEventListener("pointermove", follow, { passive: true });

  let progress = 0, slow = 0, frames = 0;
  const draw = (seconds: number, delta: number) => {
    const travel = hero.offsetHeight - height;
    const target = clamp(-hero.getBoundingClientRect().top / Math.max(1, travel * 0.8), 0, 1);
    progress += (target - progress) * (1 - Math.exp(-delta * 9));
    const p = smootherstep(progress, 0, 1);
    pointer.atX += (pointer.x - pointer.atX) * (1 - Math.exp(-delta * 4));
    pointer.atY += (pointer.y - pointer.atY) * (1 - Math.exp(-delta * 4));
    const calm = 1 - p * 0.75;
    const arrive = settle(seconds / 2.2);
    const visibleWidth = visibleHeight * camera.aspect;
    const scale = lerp(startScale, endScale, p);

    rig.scale.setScalar(scale);
    rig.position.set(visibleWidth * 0.205 * (1 - Math.min(1, p * 1.7)), lerp(visibleHeight * 0.045, -visibleHeight * 0.012, p) + Math.sin(seconds * 0.7) * 0.02 * calm, lerp(-16, 0, arrive));
    rig.rotation.y = lerp(-1.5, 0, arrive) + lerp(-0.4, 0, p) + (Math.sin(seconds * 0.32) * 0.07 + pointer.atX * 0.26) * calm;
    rig.rotation.x = lerp(0.13, 0.015, p) + pointer.atY * 0.14 * calm;
    stand.visible = p < 0.995;

    const second = settle((seconds - 0.55) / 1.7);
    phone.group.position.set(lerp(1.36, 1.8, p), lerp(-0.56, -0.32, p) + lerp(-1.4, 0, second) + Math.sin(seconds * 0.9 + 1) * 0.025, lerp(0.72, 0.5, p) + lerp(3, 0, second));
    phone.group.rotation.set(-0.05, lerp(-0.06, -0.3, p) + lerp(1.6, 0, second) + Math.sin(seconds * 0.5) * 0.05, -0.03);

    shade.position.set(phone.group.position.x - 0.1, phone.group.position.y - 0.06, 0.012);
    (shade.material as MeshBasicMaterial).opacity = second * 0.42;

    desk.pane.uniforms.turn.value = rig.rotation.y + Math.sin(seconds * 0.2) * 0.08;
    desk.pane.uniforms.power.value = 1 - p * 0.72;
    phone.pane.uniforms.turn.value = rig.rotation.y + phone.group.rotation.y + 0.35;
    scene.environmentRotation.y = Math.sin(seconds * 0.16) * 0.45 + pointer.atX * 0.5;
    key.intensity = 24 + Math.sin(seconds * 0.6) * 6;
    (spill.material as MeshBasicMaterial).opacity = 0.65 + Math.sin(seconds * 0.6) * 0.12;

    rig.updateMatrixWorld(true);
    renderer.render(scene, camera);
    // Clip space to pixels of the stage.
    view.set(width / 2, 0, 0, width / 2, 0, -height / 2, 0, height / 2, 0, 0, 1, 0, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    const unit = monitor.width / pixels;
    pin(screenElement, desk.group, pixels, screenElement.offsetHeight, unit);
    pin(phoneElement, phone.group, phoneElement.offsetWidth, phoneElement.offsetHeight, unit);

    cards.forEach(({ element, anchor, phase }, index) => {
      const [from, to] = places[element.dataset.float ?? ""] ?? places.order;
      const shown = settle((seconds - 1.2 - index * 0.16) / 1.1);
      const wave = Math.sin(seconds * (0.6 + index * 0.09) + phase);
      anchor.position.set(lerp(from[0], to[0], p), lerp(from[1], to[1], p) + wave * 0.035, lerp(from[2], to[2], p) + (1 - shown) * 1.2);
      anchor.rotation.set(wave * 0.03, lerp(from[3], to[3], p) + wave * 0.04, 0);
      anchor.updateMatrixWorld(true);
      const [w, h] = sizes.get(element) ?? [0, 0];
      // Cards keep their CSS size, a little smaller on narrow windows so none is cut by the edge.
      pin(element, anchor, w, h, (visibleHeight / height / scale) * Math.min(1, width / 1360));
      // The chart has no free place beside the text: it joins when the monitor has the stage.
      element.style.opacity = (element.dataset.float === "chart" ? shown * clamp(p * 2.5 - 1.5, 0, 1) : shown).toFixed(3);
    });

    const leave = clamp(progress / 0.34, 0, 1);
    copy.style.opacity = (1 - leave).toFixed(3);
    copy.style.transform = `translate3d(0,${(-leave * 70).toFixed(1)}px,0)`;
    copy.style.visibility = leave === 1 ? "hidden" : "";

    // A computer that cannot keep up gets fewer pixels before it gets fewer frames.
    if (++frames > 40) {
      slow = slow * 0.95 + delta * 0.05;
      if (slow > 0.026 && ratio > 0.8) {
        ratio = Math.max(0.75, ratio - 0.35);
        renderer.setPixelRatio(ratio);
        renderer.setSize(width, height, false);
        slow = 0.016; frames = 0;
      }
    }
  };

  // The screens change from fluid to fixed size with data-webgl="on", set right after this function returns.
  const resize = new ResizeObserver(fit);
  resize.observe(stage);
  cardElements.forEach((element) => resize.observe(element));
  const lost = (event: Event) => { event.preventDefault(); fail(); };
  canvas.addEventListener("webglcontextlost", lost);
  fit();
  const stop = runWhileVisible(stage, draw);

  return () => {
    stop();
    resize.disconnect();
    window.removeEventListener("pointermove", follow);
    canvas.removeEventListener("webglcontextlost", lost);
    for (const element of [screenElement, phoneElement, copy, ...cardElements]) element.removeAttribute("style");
    scene.traverse((item) => {
      if (!(item instanceof Mesh)) return;
      item.geometry.dispose();
      const material = item.material as MeshBasicMaterial;
      material.map?.dispose();
      material.dispose();
    });
    scene.environment?.dispose();
    renderer.dispose();
  };
}
