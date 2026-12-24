import {
  ACESFilmicToneMapping,
  CanvasTexture,
  DirectionalLight,
  Float32BufferAttribute,
  Mesh,
  MeshPhysicalMaterial,
  type Object3D,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { makeBell } from "../src/bell-model.js";

/** The stills of the page. scripts/render-art.mjs saves them. */

function photograph(object: Object3D, camera: PerspectiveCamera, size: [number, number], scale: number) {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(scale);
  renderer.setSize(...size);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new Scene();
  scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.8;
  const sun = new DirectionalLight(0xfff0d0, 1.5);
  sun.position.set(-2, 3, 4);
  scene.add(sun, object);
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL("image/webp", 0.9);
}

/** The bell of the first screen, for the replay. */
function renderBell(scale: number): string {
  const { body } = makeBell();
  body.rotation.y = -0.18;
  const camera = new PerspectiveCamera(24, 320 / 352, 0.1, 40);
  camera.position.set(0, 0.45, 1.275 / Math.tan(Math.PI / 15));
  camera.lookAt(0, 0.1, 0);
  return photograph(body, camera, [320, 352], scale);
}

/** The seal is a relief: its height is known for every point of a 120 by 112 field. */
const FIELD = { width: 120, height: 112 };
/** Points per unit. */
const DENSITY = 7;
const COLUMNS = FIELD.width * DENSITY;
const ROWS = FIELD.height * DENSITY;
const WAX = new Path2D(
  "M0-42C12-46 18-36 28-32 40-28 40-14 43-4 46 8 38 16 32 26 26 38 14 38 4 42-8 46-16 38-26 33-38 28-38 14-42 4-46-8-36-16-32-26-26-38-12-38 0-42Z",
);
/** Where it breaks. */
const CRACK = "6L2-41-5-24 1-15 7-6 0 4-8 14-1 23 4 34-1 45-3 56H";
const HALVES = {
  left: new Path2D(`M-60-56H${CRACK}-60Z`),
  right: new Path2D(`M60-56H${CRACK}60Z`),
};

function drawn(paint: (context: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = COLUMNS;
  canvas.height = ROWS;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.fillRect(0, 0, COLUMNS, ROWS);
  context.scale(DENSITY, DENSITY);
  context.translate(FIELD.width / 2, FIELD.height / 2);
  context.fillStyle = context.strokeStyle = "#fff";
  paint(context);
  const { data } = context.getImageData(0, 0, COLUMNS, ROWS);
  const values = Float32Array.from({ length: COLUMNS * ROWS }, (_, i) => data[4 * i]! / 255);
  return { canvas, values };
}

/** Three running means come close to a Gaussian, without the steps of an 8 bit image. */
function soften(values: Float32Array, units: number): Float32Array {
  const reach = Math.max(1, Math.round(units * DENSITY));
  const smooth = (from: Float32Array, step: number, length: number, start: (line: number) => number, lines: number) => {
    const to = new Float32Array(from.length);
    for (let line = 0; line < lines; line++) {
      const at = (i: number) => start(line) + step * Math.min(length - 1, Math.max(0, i));
      let sum = 0;
      for (let i = -reach; i <= reach; i++) sum += from[at(i)]!;
      for (let i = 0; i < length; i++) {
        to[at(i)] = sum / (2 * reach + 1);
        sum += from[at(i + reach + 1)]! - from[at(i - reach)]!;
      }
    }
    return to;
  };
  let result = values;
  for (let round = 0; round < 3; round++) {
    result = smooth(result, 1, COLUMNS, (row) => row * COLUMNS, ROWS);
    result = smooth(result, COLUMNS, ROWS, (column) => column, COLUMNS);
  }
  return result;
}

/** 0 at the edge of a shape, 1 further inside, round in between. */
function rounded(shape: Float32Array, units: number): Float32Array {
  return soften(shape, units).map((value) => {
    const inside = Math.min(1, Math.max(0, 2 * value - 1));
    return Math.sqrt(1 - (1 - inside) ** 2);
  });
}

/** npm's mark in wax, whole or as one of its halves. */
function renderSeal(half: Path2D | null, scale: number): string {
  const piece = drawn((context) => {
    if (half) context.clip(half);
    context.fill(WAX);
  });
  const whole = drawn((context) => context.fill(WAX)).values;
  const stamp = drawn((context) => {
    context.arc(0, 0, 31, 0, 2 * Math.PI);
    context.fill();
  }).values;
  const print = drawn((context) => {
    context.lineWidth = 1.8;
    context.arc(0, 0, 26.5, 0, 2 * Math.PI);
    context.stroke();
    context.font = '700 24px "Barlow Semi Condensed"';
    context.textAlign = "center";
    context.fillText("npm", 0, 7);
  }).values;
  const [edge, pressed, raised, broken] = [
    rounded(whole, 2.6),
    soften(stamp, 0.7),
    soften(print, 0.25),
    rounded(piece.values, 0.5),
  ];

  const geometry = new PlaneGeometry(FIELD.width, FIELD.height, COLUMNS - 1, ROWS - 1);
  const position = geometry.getAttribute("position");
  const shades: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const [x, y] = [position.getX(i), position.getY(i)];
    const uneven = 0.35 * Math.sin(x / 7 + 1) * Math.cos(y / 6) + 0.2 * Math.sin((x - y) / 4);
    const wax = 6 * edge[i]! - 2.6 * pressed[i]! + 1.7 * raised[i]! + uneven * (1 - pressed[i]!);
    position.setZ(i, wax - 1.5 * (1 - broken[i]!));
    // Raised parts are worn and a little paler, so the name is easy to read.
    shades.push(1 + 0.8 * raised[i]!, 1 + 9 * raised[i]!, 1 + 9 * raised[i]!);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(shades, 3));
  geometry.computeVertexNormals();
  const material = new MeshPhysicalMaterial({
    color: 0x7d110c,
    vertexColors: true,
    roughness: 0.42,
    specularIntensity: 0.45,
    clearcoat: 0.2,
    clearcoatRoughness: 0.25,
    alphaMap: new CanvasTexture(piece.canvas),
    transparent: true,
  });
  const camera = new PerspectiveCamera(8, FIELD.width / FIELD.height, 10, 2_000);
  camera.position.z = FIELD.height / 2 / Math.tan(Math.PI / 45);
  return photograph(new Mesh(geometry, material), camera, [480, 448], scale);
}

Object.assign(window, {
  async renderArt(scale: number) {
    await document.fonts.load('700 24px "Barlow Semi Condensed"');
    return {
      bell: renderBell(scale),
      seal: renderSeal(null, 1.75 * scale),
      "seal-left": renderSeal(HALVES.left, 1.75 * scale),
      "seal-right": renderSeal(HALVES.right, 1.75 * scale),
    };
  },
});
