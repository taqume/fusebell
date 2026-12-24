import {
  ACESFilmicToneMapping,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PMREMGenerator,
  PerspectiveCamera,
  PointLight,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  SphereGeometry,
  SplineCurve,
  TorusGeometry,
  Vector2,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

/** A brass bell with an enamel band. It hangs on a wire and swings like a pendulum. */

const BRASS = 0xc9a24a;
const AMBER = 0xf4b223;
const MARK =
  "M8 51c6-4 8-10 8-21C16 17 25 9 38 9h15v10H39c-8 0-12 4-12 11h12v9H27v12z";

/** Outer wall from the crown to the lip. The band follows the same curve. */
const wall = new SplineCurve(
  [
    [0.02, 1.02],
    [0.3, 0.98],
    [0.5, 0.82],
    [0.58, 0.55],
    [0.62, 0.2],
    [0.7, -0.15],
    [0.86, -0.48],
    [1.08, -0.72],
  ].map(([x, y]) => new Vector2(x, y)),
);
const inside = new SplineCurve(
  [
    [1.02, -0.8],
    [0.8, -0.52],
    [0.62, -0.15],
    [0.54, 0.2],
    [0.48, 0.55],
    [0.02, 0.86],
  ].map(([x, y]) => new Vector2(x, y)),
);

function bandTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 256;
  const paint = canvas.getContext("2d")!;
  paint.fillStyle = "#0e5a46";
  paint.fillRect(0, 0, 2048, 256);
  paint.fillStyle = "#c9a24a";
  paint.fillRect(0, 0, 2048, 12);
  paint.fillRect(0, 244, 2048, 12);
  const mark = new Path2D(MARK);
  for (let i = 0; i < 8; i++) {
    paint.save();
    paint.translate(i * 256 + 50, 32);
    paint.scale(3, 3);
    paint.fillStyle = "#eef2f1";
    paint.fill(mark);
    paint.beginPath();
    paint.arc(47.5, 34.5, 4.8, 0, Math.PI * 2);
    paint.fillStyle = "#f4b223";
    paint.fill();
    paint.restore();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

export function createBell(canvas: HTMLCanvasElement, stage: HTMLElement, still: boolean) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  const scene = new Scene();
  const light = new PMREMGenerator(renderer);
  scene.environment = light.fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.75;
  light.dispose();
  const camera = new PerspectiveCamera(30, 1, 0.1, 30);

  const brass = new MeshPhysicalMaterial({
    color: BRASS,
    metalness: 1,
    roughness: 0.24,
    clearcoat: 0.6,
    clearcoatRoughness: 0.2,
    side: DoubleSide,
  });
  const hanger = new Group();
  hanger.position.y = 1.5;
  const body = new Group();
  body.position.y = -1.5;
  hanger.add(body);
  scene.add(hanger);

  body.add(
    new Mesh(
      new LatheGeometry([...wall.getPoints(60), new Vector2(1.1, -0.78), ...inside.getPoints(40)], 96),
      brass,
    ),
  );
  const points = Array.from({ length: 24 }, (_, i) => {
    const { x, y } = wall.getPoint(0.76 - (0.24 * i) / 23);
    return new Vector2(x + 0.012, y);
  });
  body.add(
    new Mesh(
      new LatheGeometry(points, 96),
      new MeshPhysicalMaterial({
        map: bandTexture(),
        roughness: 0.3,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
      }),
    ),
  );
  const loop = new Mesh(new TorusGeometry(0.17, 0.055, 20, 48), brass);
  loop.position.y = 1.16;
  const wire = new Mesh(
    new CylinderGeometry(0.022, 0.022, 6, 12),
    new MeshStandardMaterial({ color: 0x0a4435, roughness: 0.6 }),
  );
  wire.position.y = 4.3;
  body.add(loop, wire);

  const clapper = new Group();
  clapper.position.y = 0.7;
  const glow = new MeshStandardMaterial({ color: AMBER, emissive: AMBER, emissiveIntensity: 0.25, roughness: 0.35 });
  const ball = new Mesh(new SphereGeometry(0.2, 32, 24), glow);
  ball.position.y = -1.62;
  const rod = new Mesh(new CylinderGeometry(0.03, 0.03, 1.5, 12), brass);
  rod.position.y = -0.8;
  clapper.add(ball, rod);
  body.add(clapper);
  const lamp = new PointLight(AMBER, 0, 6);
  lamp.position.set(0, -1, 1.2);
  scene.add(lamp);

  let angle = 0.05;
  let speed = 0;
  let clapperAngle = 0;
  let clapperSpeed = 0;
  let turn = 0;
  let wanted = 0;
  let rungAt = -Infinity;
  let last = 0;
  let frame = 0;

  function draw(now: number): void {
    const step = Math.min(0.033, (now - last) / 1_000);
    last = now;
    // The clapper is lighter and swings freer than the bell. The wall stops it.
    speed += (-14 * Math.sin(angle) - 0.75 * speed) * step;
    angle += speed * step;
    clapperSpeed += (-22 * Math.sin(clapperAngle + angle) - 0.9 * clapperSpeed) * step;
    clapperAngle += clapperSpeed * step;
    if (Math.abs(clapperAngle) > 0.36) {
      clapperAngle = Math.sign(clapperAngle) * 0.36;
      clapperSpeed *= -0.45;
    }
    turn += (wanted - turn) * Math.min(1, step * 4);
    const since = Math.max(0, now - rungAt) / 1_000;
    const sway = still ? 0 : Math.sin(now / 1_400) * 0.02;
    hanger.rotation.set(0.06, 0, angle + sway);
    body.rotation.y = turn + (still ? 0 : now / 14_000);
    clapper.rotation.set(0, -body.rotation.y, 0);
    clapper.children.forEach((part) => (part.position.x = part.position.y * Math.sin(-clapperAngle)));
    const heat = Math.exp(-since * 1.3);
    glow.emissiveIntensity = 0.25 + heat * 2.2;
    lamp.intensity = heat * 9;
    renderer.render(scene, camera);
  }

  function loopFrames(now: number): void {
    draw(now);
    frame = requestAnimationFrame(loopFrames);
  }

  function resize(): void {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // The whole swing has to fit, also on a narrow stage.
    camera.position.set(0, -0.15, Math.max(6, 6.4 / Math.min(1, camera.aspect * 1.05)));
    camera.lookAt(0, 0.02, 0);
    camera.updateProjectionMatrix();
    if (still) draw(performance.now());
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  if (!still) {
    stage.addEventListener("pointermove", ({ clientX }) => {
      const { left, width } = stage.getBoundingClientRect();
      wanted = ((clientX - left) / width - 0.5) * 1.6;
    });
    // Nothing is drawn while nobody can see it.
    new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      if (!entry?.isIntersecting) return;
      last = performance.now();
      frame = requestAnimationFrame(loopFrames);
    }).observe(canvas);
  }

  return {
    ring(): void {
      if (still) return;
      rungAt = performance.now();
      const side = angle >= 0 ? 1 : -1;
      speed += side * 2.1;
      clapperSpeed -= side * 5;
    },
  };
}
