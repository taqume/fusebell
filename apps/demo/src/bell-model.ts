import {
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  SphereGeometry,
  SplineCurve,
  TorusGeometry,
  Vector2,
} from "three";

/** A brass bell with an enamel band. The first screen moves it, art/scene.ts takes its picture. */

export const BRASS = 0xc9a24a;
export const AMBER = 0xf4b223;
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

export const makeBrass = () =>
  new MeshPhysicalMaterial({
    color: BRASS,
    metalness: 1,
    roughness: 0.24,
    clearcoat: 0.6,
    clearcoatRoughness: 0.2,
    side: DoubleSide,
  });

export function makeBell() {
  const brass = makeBrass();
  const body = new Group();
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
  body.add(loop);

  const clapper = new Group();
  clapper.position.y = 0.7;
  const glow = new MeshStandardMaterial({ color: AMBER, emissive: AMBER, emissiveIntensity: 0.25, roughness: 0.35 });
  const ball = new Mesh(new SphereGeometry(0.2, 32, 24), glow);
  ball.position.y = -1.62;
  const rod = new Mesh(new CylinderGeometry(0.03, 0.03, 1.5, 12), brass);
  rod.position.y = -0.8;
  clapper.add(ball, rod);
  body.add(clapper);
  return { body, clapper, glow };
}
