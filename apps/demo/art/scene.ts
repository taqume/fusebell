import {
  ACESFilmicToneMapping,
  DirectionalLight,
  PMREMGenerator,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { makeBell } from "../src/bell-model.js";

/** The bell of the first screen as a still for the replay. scripts/render-art.mjs saves it. */

const WIDTH = 320;
const HEIGHT = 352;

export function renderBell(scale = 1): string {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(scale);
  renderer.setSize(WIDTH, HEIGHT);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new Scene();
  scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.8;
  const sun = new DirectionalLight(0xfff0d0, 1.5);
  sun.position.set(-2, 3, 4);
  const { body } = makeBell();
  body.rotation.y = -0.18;
  scene.add(sun, body);
  const camera = new PerspectiveCamera(24, WIDTH / HEIGHT, 0.1, 40);
  camera.position.set(0, 0.45, 1.275 / Math.tan(Math.PI / 15));
  camera.lookAt(0, 0.1, 0);
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL("image/webp", 0.9);
}

Object.assign(window, { renderBell });
