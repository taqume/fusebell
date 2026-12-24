import {
  ACESFilmicToneMapping,
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CircleGeometry,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Object3D,
  PMREMGenerator,
  PerspectiveCamera,
  PointLight,
  SRGBColorSpace,
  Scene,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { AMBER, makeBell, makeBrass } from "../src/bell-model.js";

/** The pieces of the replay, in the material of the bell. scripts/render-art.mjs saves their pictures. */

const enamel = (color: number | string, roughness = 0.28) =>
  new MeshPhysicalMaterial({ color, roughness, clearcoat: 1, clearcoatRoughness: 0.1 });
const lit = (color: number, strength = 1.4) =>
  new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: strength });
const brass = makeBrass();
const PORCELAIN = 0xeef2f1;
const GREEN = 0x0b5f49;
const DARK = 0x14211d;

function put(parent: Object3D, geometry: ConstructorParameters<typeof Mesh>[0], material: Mesh["material"], x = 0, y = 0, z = 0): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function picture(width: number, height: number, paint: (c: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  paint(canvas.getContext("2d")!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function phone(): Group {
  const group = new Group();
  put(group, new RoundedBoxGeometry(1.12, 2.05, 0.2, 8, 0.1), enamel(DARK, 0.35));
  const screen = picture(512, 960, (c) => {
    c.fillStyle = "#eef2f1";
    c.beginPath();
    c.roundRect(0, 0, 512, 960, 60);
    c.fill();
    c.fillStyle = "#0e5a46";
    c.beginPath();
    c.roundRect(46, 90, 420, 330, 44);
    c.fill();
    c.fillStyle = "#f4b223";
    c.beginPath();
    c.arc(256, 255, 96, 0, 7);
    c.fill();
    c.fillStyle = "#b9c9c2";
    for (const [y, w] of [[500, 420], [600, 420], [700, 280]] as const) {
      c.beginPath();
      c.roundRect(46, y, w, 58, 29);
      c.fill();
    }
  });
  const face = put(group, new BoxGeometry(1, 1.9, 0.01), new MeshPhysicalMaterial({ map: screen, transparent: true, roughness: 0.2, clearcoat: 1 }), 0, 0, 0.101);
  face.renderOrder = 1;
  for (let i = 0; i < 4; i++) put(group, new CylinderGeometry(0.34, 0.34, 0.11, 48), brass, 0.62 + (i % 2) * 0.05, -0.95 + i * 0.125, 0.42);
  group.rotation.set(0.05, -0.42, 0.06);
  group.position.x = -0.15;
  return group;
}

function thief(): Group {
  const group = new Group();
  const coat = enamel(0x1b2a30, 0.62);
  put(group, new LatheGeometry([[0, -1], [0.86, -1], [0.88, -0.82], [0.7, -0.4], [0.46, -0.08], [0.3, 0.06], [0, 0.1]].map(([x, y]) => new Vector2(x, y)), 64), coat);
  put(group, new SphereGeometry(0.52, 48, 32), enamel(0x3a4d50, 0.62), 0, 0.42, 0);
  // A cap, and a mask with two eyes that shine.
  const cap = put(group, new SphereGeometry(0.56, 48, 24, 0, 7, 0, 1.25), coat, 0, 0.5, -0.02);
  cap.rotation.x = -0.12;
  const rim = put(group, new TorusGeometry(0.53, 0.075, 16, 64), enamel(0xa81c14), 0, 0.66, 0);
  rim.rotation.x = Math.PI / 2 - 0.12;
  for (const side of [-1, 1]) {
    const eye = put(group, new SphereGeometry(0.095, 24, 16), lit(0xffe9b8, 0.5), side * 0.18, 0.43, 0.46);
    eye.scale.set(1.15, 0.75, 0.5);
    put(group, new SphereGeometry(0.04, 16, 12), enamel(0x05100c), side * 0.18 - 0.03, 0.43, 0.51);
  }
  // The stolen key.
  const key = new Group();
  put(key, new TorusGeometry(0.2, 0.065, 20, 40), enamel(0xf0a400));
  put(key, new CylinderGeometry(0.055, 0.055, 0.72, 16), enamel(0xf0a400), 0, -0.54);
  for (const y of [-0.66, -0.84]) put(key, new BoxGeometry(0.2, 0.08, 0.08), enamel(0xf0a400), 0.12, y);
  key.position.set(-0.5, 0.02, 0.8);
  key.rotation.z = -0.5;
  put(group, new SphereGeometry(0.17, 24, 16), coat, -0.52, -0.22, 0.72);
  group.add(key);
  group.rotation.y = -0.32;
  group.position.x = 0.08;
  return group;
}

function house(): Group {
  const group = new Group();
  put(group, new RoundedBoxGeometry(1.4, 1.1, 1.1, 6, 0.05), enamel(PORCELAIN), 0, -0.45);
  const gable = new Shape([[-0.92, 0], [0.92, 0], [0, 0.86]].map(([x, y]) => new Vector2(x, y)));
  put(group, new ExtrudeGeometry(gable, { depth: 1.2, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 5 }), enamel(GREEN), 0, 0.1, -0.6);
  put(group, new BoxGeometry(0.22, 0.6, 0.22), enamel(0xa81c14), 0.5, 0.75, -0.2);
  put(group, new RoundedBoxGeometry(0.34, 0.66, 0.08, 4, 0.04), enamel(GREEN), -0.32, -0.66, 0.55);
  put(group, new SphereGeometry(0.035, 12, 12), brass, -0.21, -0.66, 0.61);
  put(group, new RoundedBoxGeometry(0.44, 0.4, 0.06, 4, 0.03), lit(0xf59a0a, 0.45), 0.32, -0.45, 0.55);
  put(group, new BoxGeometry(0.03, 0.4, 0.09), enamel(PORCELAIN), 0.32, -0.45, 0.56);
  put(group, new BoxGeometry(0.44, 0.03, 0.09), enamel(PORCELAIN), 0.32, -0.45, 0.56);
  put(group, new CylinderGeometry(0.14, 0.14, 0.05, 32), lit(0xf59a0a, 0.45), 0, 0.42, 0.66).rotation.x = Math.PI / 2;
  group.rotation.set(0.1, -0.5, 0);
  return group;
}

function bot(): Group {
  const group = new Group();
  put(group, new RoundedBoxGeometry(1.3, 0.95, 0.9, 8, 0.26), enamel(PORCELAIN), 0, 0.3);
  put(group, new RoundedBoxGeometry(1, 0.6, 0.2, 8, 0.1), enamel(DARK, 0.2), 0, 0.3, 0.39);
  for (const side of [-1, 1]) {
    const eye = put(group, new SphereGeometry(0.1, 24, 16), lit(0xf59a0a, 0.9), side * 0.23, 0.32, 0.47);
    eye.scale.set(1, 1.35, 0.5);
    put(group, new CylinderGeometry(0.17, 0.17, 0.14, 32), brass, side * 0.69, 0.3).rotation.z = Math.PI / 2;
  }
  put(group, new CylinderGeometry(0.03, 0.03, 0.34, 12), brass, 0, 0.93);
  put(group, new SphereGeometry(0.1, 24, 16), lit(0xf59a0a, 0.5), 0, 1.12);
  put(group, new RoundedBoxGeometry(0.86, 0.75, 0.62, 8, 0.2), enamel(GREEN), 0, -0.6);
  // npm's signature as a seal in both hands.
  const wax = picture(256, 256, (c) => {
    c.fillStyle = "#c22d22";
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = "#7f1813";
    c.lineWidth = 9;
    c.beginPath();
    c.arc(128, 128, 98, 0, 7);
    c.stroke();
    c.fillStyle = "#ffe9e4";
    c.font = '700 86px "Barlow Semi Condensed"';
    c.textAlign = "center";
    c.fillText("npm", 128, 152);
  });
  const seal = put(group, new CylinderGeometry(0.44, 0.47, 0.12, 13), enamel(0xa81c14), 0, -0.62, 0.55);
  seal.rotation.x = Math.PI / 2;
  put(group, new CircleGeometry(0.41, 48), new MeshPhysicalMaterial({ map: wax, roughness: 0.6, clearcoat: 0.3 }), 0, -0.62, 0.616);
  for (const side of [-1, 1]) put(group, new SphereGeometry(0.14, 24, 16), brass, side * 0.5, -0.58, 0.52);
  group.rotation.set(0.05, 0.32, 0);
  return group;
}

function vault(locked: boolean): Group {
  const group = new Group();
  put(group, new RoundedBoxGeometry(2, 1.95, 1.1, 8, 0.16), enamel(GREEN), 0, 0, -0.3);
  put(group, new RoundedBoxGeometry(1.66, 1.6, 0.14, 6, 0.06), enamel(0x0e5a46, 0.4), 0, 0, 0.26);
  const door = put(group, new CylinderGeometry(0.68, 0.72, 0.18, 64), enamel(PORCELAIN), 0, 0, 0.38);
  door.rotation.x = Math.PI / 2;
  put(group, new TorusGeometry(0.7, 0.065, 20, 72), brass, 0, 0, 0.44);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    put(group, new SphereGeometry(0.055, 16, 12), brass, Math.cos(a) * 0.57, Math.sin(a) * 0.57, 0.47);
  }
  const wheel = new Group();
  put(wheel, new TorusGeometry(0.34, 0.05, 16, 48), brass);
  for (let i = 0; i < 3; i++) put(wheel, new CylinderGeometry(0.035, 0.035, 0.86, 12), brass).rotation.z = (i * Math.PI) / 3;
  put(wheel, new SphereGeometry(0.11, 24, 16), brass);
  wheel.position.z = 0.62;
  wheel.rotation.z = locked ? 0.52 : 0;
  group.add(wheel);
  for (const y of [0.45, -0.45]) put(group, new CylinderGeometry(0.09, 0.09, 0.34, 24), brass, -0.86, y, 0.3);
  put(group, new SphereGeometry(0.1, 24, 16), locked ? lit(0xf59a0a, 1) : enamel(0x2e5a4c), 0.7, 0.68, 0.36);
  if (locked) {
    const glow = new PointLight(AMBER, 2.2, 3);
    glow.position.set(0.8, 0.8, 0.9);
    group.add(glow);
  }
  group.rotation.set(0.06, -0.38, 0);
  return group;
}

/** A glass fuse. Its wire glows, or it is torn and the glass is sooty. */
function fuse(blown: boolean): Group {
  const group = new Group();
  const cap = [[0, 0], [0.5, 0], [0.56, 0.05], [0.56, 0.18], [0.52, 0.22], [0.52, 0.3], [0.56, 0.34], [0.56, 0.62], [0.5, 0.68], [0.44, 0.68]];
  for (const side of [-1, 1]) {
    const mesh = put(group, new LatheGeometry(cap.map(([x, y]) => new Vector2(x, y)), 64), brass, side * 1.75);
    mesh.rotation.z = side * (Math.PI / 2);
  }
  const wire = (from: number, to: number, droop = 0) => {
    const points = Array.from({ length: 90 }, (_, i) => {
      const t = i / 89;
      const x = from + (to - from) * t;
      return new Vector3(x, Math.sin(x * 15) * 0.15 - droop * t * t, Math.cos(x * 15) * 0.15);
    });
    put(group, new TubeGeometry(new CatmullRomCurve3(points), 260, 0.03, 10), blown ? enamel(0xb07a35, 0.5) : lit(0xf58a07, 1.1));
  };
  if (blown) {
    wire(-1.2, -0.34, 0.2);
    wire(1.2, 0.36, 0.24);
  } else {
    wire(-1.2, 1.2);
    const glow = new PointLight(AMBER, 5, 3);
    glow.position.set(0, 0.1, 0.8);
    group.add(glow);
  }
  const soot = picture(512, 128, (c) => {
    c.fillStyle = "rgb(214 236 229 / 0.2)";
    c.fillRect(0, 0, 512, 128);
    if (!blown) return;
    const cloud = c.createLinearGradient(0, 0, 0, 128);
    cloud.addColorStop(0.12, "rgb(28 18 10 / 0)");
    cloud.addColorStop(0.5, "rgb(28 18 10 / 0.82)");
    cloud.addColorStop(0.88, "rgb(28 18 10 / 0)");
    c.fillStyle = cloud;
    c.fillRect(0, 0, 512, 128);
  });
  const glass = put(
    group,
    new CylinderGeometry(0.43, 0.43, 2.6, 64, 1, true),
    new MeshPhysicalMaterial({ map: soot, transparent: true, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.6, depthWrite: false }),
  );
  glass.rotation.z = Math.PI / 2;
  group.rotation.set(0.12, 0, 0);
  return group;
}

function bell(): Group {
  const { body } = makeBell();
  body.rotation.y = -0.18;
  return body;
}

/** Each piece with its picture's size and the height that has to fit into it. */
const PIECES: Record<string, { make: () => Group; width: number; height: number; fits: number; y?: number }> = {
  phone: { make: phone, width: 320, height: 320, fits: 2.75 },
  thief: { make: thief, width: 320, height: 320, fits: 2.65, y: -0.02 },
  house: { make: house, width: 320, height: 320, fits: 2.7, y: -0.02 },
  bot: { make: bot, width: 320, height: 320, fits: 2.75, y: 0.06 },
  vault: { make: () => vault(false), width: 480, height: 480, fits: 2.6 },
  "vault-locked": { make: () => vault(true), width: 480, height: 480, fits: 2.6 },
  fuse: { make: () => fuse(false), width: 640, height: 224, fits: 1.36 },
  "fuse-blown": { make: () => fuse(true), width: 640, height: 224, fits: 1.36 },
  bell: { make: bell, width: 320, height: 352, fits: 2.55, y: 0.1 },
};

export async function renderAll(scale = 1): Promise<Record<string, string>> {
  await document.fonts.load('700 86px "Barlow Semi Condensed"');
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(scale);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const room = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture;
  const images: Record<string, string> = {};
  for (const [name, { make, width, height, fits, y = 0 }] of Object.entries(PIECES)) {
    const scene = new Scene();
    scene.environment = room;
    scene.environmentIntensity = 0.8;
    const sun = new DirectionalLight(0xfff0d0, 1.5);
    sun.position.set(-2, 3, 4);
    scene.add(sun, make());
    renderer.setSize(width, height);
    const camera = new PerspectiveCamera(24, width / height, 0.1, 40);
    camera.position.set(0, y + 0.35, fits / 2 / Math.tan(Math.PI / 15));
    camera.lookAt(0, y, 0);
    renderer.render(scene, camera);
    images[name] = renderer.domElement.toDataURL("image/webp", 0.9);
  }
  return images;
}

Object.assign(window, { renderAll });
