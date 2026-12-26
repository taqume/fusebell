import {
  ACESFilmicToneMapping,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PMREMGenerator,
  PerspectiveCamera,
  PointLight,
  QuadraticBezierCurve3,
  Scene,
  TubeGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { AMBER, makeBell } from "./bell-model.js";

/** The bell of the first screen: a pendulum on a rope that gives way. */

/** Where the bell hangs on its rope, and where the rope is fixed, above the picture. */
const LOOP_Y = 1.3;
const ROPE = 2.6;
const GRAVITY = 14;
/** A frame that takes longer than this is late. After a few of them the bell only moves when it is rung. */
const LATE_MS = 50;
const LATE_FRAMES = 4;
const RING_MS = 6_000;
/** The most a bell can hold, however often it is pushed. This is a swing of about 35 degrees. */
const MAX_ENERGY = GRAVITY * (1 - Math.cos(0.62));

export function createBell(canvas: HTMLCanvasElement, stage: HTMLElement) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  const scene = new Scene();
  const light = new PMREMGenerator(renderer);
  scene.environment = light.fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.75;
  light.dispose();
  const camera = new PerspectiveCamera(30, 1, 0.1, 30);

  const { body, clapper, glow } = makeBell();
  body.position.y = -LOOP_Y;
  const hanger = new Group();
  hanger.add(body);
  const rope = new Mesh<BufferGeometry, MeshStandardMaterial>(
    new BufferGeometry(),
    new MeshStandardMaterial({ color: 0x2c8468, roughness: 0.7 }),
  );
  const lamp = new PointLight(AMBER, 0, 6);
  lamp.position.set(0, -1, 1.2);
  scene.add(hanger, rope, lamp);

  let angle = 0.05;
  let speed = 0;
  /** The rope follows the bell late, and trembles after a push. */
  let ropeAngle = 0;
  let ropeSpeed = 0;
  let clapperAngle = 0;
  let clapperSpeed = 0;
  let turn = 0;
  let wanted = 0;
  let rungAt = -1e6;
  let last = 0;
  let frame = 0;
  let late = 0;

  function hangOn(sway: number, tremble: number): void {
    const lean = ropeAngle + sway;
    const top = new Vector3(0, LOOP_Y + ROPE, 0);
    hanger.position.set(ROPE * Math.sin(lean), LOOP_Y + ROPE * (1 - Math.cos(lean)), 0);
    // Close to the bell the rope points along it, further up it hangs from its own end.
    const bend = new Vector3(
      hanger.position.x - Math.sin(angle) * 0.9 + tremble,
      hanger.position.y + Math.cos(angle) * 0.9,
      0,
    );
    rope.geometry.dispose();
    rope.geometry = new TubeGeometry(new QuadraticBezierCurve3(top, bend, hanger.position), 28, 0.026, 8);
  }

  function draw(now: number): void {
    const step = Math.min(0.033, (now - last) / 1_000);
    last = now;
    // The clapper is lighter and swings freer than the bell. The wall stops it.
    speed += (-GRAVITY * Math.sin(angle) - 0.75 * speed) * step;
    angle += speed * step;
    ropeSpeed += ((angle * -0.22 - ropeAngle) * 30 - 3 * ropeSpeed) * step;
    ropeAngle += ropeSpeed * step;
    clapperSpeed += (-22 * Math.sin(clapperAngle + angle) - 0.9 * clapperSpeed) * step;
    clapperAngle += clapperSpeed * step;
    if (Math.abs(clapperAngle) > 0.36) {
      clapperAngle = Math.sign(clapperAngle) * 0.36;
      clapperSpeed *= -0.45;
    }
    turn += (wanted - turn) * Math.min(1, step * 4);
    const since = Math.max(0, now - rungAt) / 1_000;
    const sway = Math.sin(now / 1_400) * 0.012;
    hangOn(sway, Math.sin(since * 26) * 0.09 * Math.exp(-since * 2.4));
    hanger.rotation.set(0.06, 0, angle + sway);
    body.rotation.y = turn + now / 14_000;
    clapper.rotation.set(0, -body.rotation.y, 0);
    clapper.children.forEach((part) => (part.position.x = part.position.y * Math.sin(-clapperAngle)));
    const heat = Math.exp(-since * 1.3);
    glow.emissiveIntensity = 0.25 + heat * 2.2;
    lamp.intensity = heat * 9;
    renderer.render(scene, camera);
  }

  function loopFrames(now: number): void {
    // Without a graphics card every picture blocks the page, so the bell has to rest.
    if (late < LATE_FRAMES) late = now - last > LATE_MS ? late + 1 : Math.max(0, late - 1);
    draw(now);
    if (late < LATE_FRAMES || now - rungAt < RING_MS) frame = requestAnimationFrame(loopFrames);
  }

  function start(): void {
    cancelAnimationFrame(frame);
    last = performance.now();
    frame = requestAnimationFrame(loopFrames);
  }

  function resize(): void {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // The whole swing has to fit, also on a narrow stage.
    camera.position.set(0, 0.05, Math.max(6.7, 7.4 / Math.min(1, camera.aspect)));
    camera.lookAt(0, 0.2, 0);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  stage.addEventListener("pointermove", ({ clientX }) => {
    const { left, width } = stage.getBoundingClientRect();
    wanted = ((clientX - left) / width - 0.5) * 1.6;
  });
  // Nothing is drawn while nobody can see it.
  new IntersectionObserver(([entry]) => {
    if (entry?.isIntersecting) start();
    else cancelAnimationFrame(frame);
  }).observe(canvas);

  return {
    /** The page moves under the bell, and a visitor who scrolls sees it sway. */
    sway(pixels: number): void {
      const push = Math.max(-0.5, Math.min(0.5, pixels * 0.004));
      if (GRAVITY * (1 - Math.cos(angle)) + (speed + push) ** 2 / 2 < MAX_ENERGY / 3) speed += push;
    },
    ring(): void {
      rungAt = performance.now();
      const side = Math.sign(speed) || 1;
      const height = GRAVITY * (1 - Math.cos(angle));
      const fastest = Math.sqrt(2 * Math.max(0, MAX_ENERGY - height));
      speed = side * Math.min(fastest, Math.abs(speed) + 2.1);
      clapperSpeed -= side * 5;
      if (late >= LATE_FRAMES) start();
    },
  };
}
