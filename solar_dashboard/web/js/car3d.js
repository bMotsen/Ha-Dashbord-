// 3D-ID.3 ud fra bilens eget billede (img/id3.png): silhuetten er trukket ud som et legeme, og fotoet ligger på begge sider.
// Kan drejes med fingeren/musen. Hentes først, når man trykker på 3D-knappen.
let T = null, state = null, OUT = null;

function taper(geo, k = 0.16, top = 0.14, hh = 1) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const f = (1 - k * Math.pow(Math.min(1, Math.abs(x) / 2.2), 3)) * (1 - top * Math.max(0, y / hh - 0.45));
    p.setZ(i, p.getZ(i) * f);
  }
  geo.computeVertexNormals(); return geo;
}

export async function open3D(host) {
  T ||= await import("./vendor/three.module.min.js");
  const { RoomEnvironment } = await import("./vendor/RoomEnvironment.js");
  OUT ||= await (await fetch("js/id3_outline.json")).json();
  const THREE = T;
  const W = () => host.clientWidth, H = () => host.clientHeight;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(W(), H());
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const cam = new THREE.PerspectiveCamera(30, W() / H(), 0.1, 50);
  const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.set(3, 6, 4); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 }); scene.add(key, new THREE.HemisphereLight(0xdcebe6, 0x0a1412, 0.5));

  const tex = await new THREE.TextureLoader().loadAsync("img/id3.png");
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const L = 4.3, s = L / OUT.w, Hh = OUT.h * s;
  const shape = new THREE.Shape();
  OUT.pts.forEach(([px, py], i) => { const x = (px - OUT.w / 2) * s, y = (OUT.h - py) * s; i ? shape.lineTo(x, y) : shape.moveTo(x, y); });
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.45, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.03, bevelSegments: 4, curveSegments: 6 });
  geo.translate(0, 0, -0.725);
  // billedet projiceres fra siden: uv fra x/y (før formen smalnes af)
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / s / OUT.w + 0.5, pos.getY(i) / s / OUT.h);
  taper(geo, 0.16, 0.14, Hh);
  const photo = new THREE.MeshBasicMaterial({ map: tex });
  const paint = new THREE.MeshPhysicalMaterial({ color: 0x9fa3a5, metalness: 0.7, roughness: 0.3, clearcoat: 1 });
  const car = new THREE.Group(); scene.add(car);
  const m = new THREE.Mesh(geo, [photo, paint]); m.castShadow = true; car.add(m);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 64), new THREE.ShadowMaterial({ opacity: 0.35 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

  let yaw = -0.55, pitch = 0.1, vel = 0, drag = false, lx = 0, ly = 0, idle = 0, run = true;
  const place = () => {
    const d = (W() / H() < 1 ? 9.5 : 6.6);
    car.rotation.y = yaw; cam.position.set(0, 0.9 + Math.sin(pitch) * d, Math.cos(pitch) * d);
    cam.lookAt(0, 0.8, 0); cam.aspect = W() / H(); cam.updateProjectionMatrix();
  };
  const el = renderer.domElement; el.style.touchAction = "none"; el.style.cursor = "grab";
  el.addEventListener("pointerdown", (e) => { drag = true; lx = e.clientX; ly = e.clientY; idle = 0; el.setPointerCapture(e.pointerId); el.style.cursor = "grabbing"; });
  el.addEventListener("pointermove", (e) => { if (!drag) return; vel = (e.clientX - lx) * 0.008; yaw += vel; pitch = Math.max(0.02, Math.min(0.7, pitch + (e.clientY - ly) * 0.004)); lx = e.clientX; ly = e.clientY; });
  const up = () => { drag = false; el.style.cursor = "grab"; };
  el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  const ro = new ResizeObserver(() => { renderer.setSize(W(), H()); place(); }); ro.observe(host);
  let last = performance.now();
  const loop = (t) => {
    if (!run) return;
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    if (!drag) { idle += dt; if (Math.abs(vel) > 0.0005) { yaw += vel; vel *= 0.94; } else if (idle > 1.2) yaw -= dt * 0.35; }
    place(); renderer.render(scene, cam); requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  state = { dispose() { run = false; ro.disconnect(); renderer.dispose(); renderer.domElement.remove(); } };
  return state;
}
export function close3D() { state?.dispose(); state = null; }
