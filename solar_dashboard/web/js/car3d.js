// 3D-ID.3: tegnet i three.js (stiliseret), kan drejes med fingeren/musen. Hentes først, når man trykker på 3D-knappen.
let T = null, state = null;

function body(THREE) {
  const X = -2.13; // midt på bilen
  const sh = new THREE.Shape();
  const rear = 0.78 + X, front = 3.55 + X, wr = 0.47, wy = 0.37;
  sh.moveTo(0.1 + X, 0.26);
  sh.lineTo(rear - wr, 0.26);
  sh.absarc(rear, wy, wr, Math.PI, 0, true);
  sh.lineTo(front - wr, 0.26);
  sh.absarc(front, wy, wr, Math.PI, 0, true);
  sh.lineTo(4.17 + X, 0.26);
  sh.quadraticCurveTo(4.27 + X, 0.3, 4.26 + X, 0.55);
  sh.quadraticCurveTo(4.25 + X, 0.78, 4.1 + X, 0.84);
  sh.bezierCurveTo(3.6 + X, 0.92, 3.3 + X, 0.98, 3.05 + X, 1.0);
  sh.lineTo(0.5 + X, 1.0);
  sh.quadraticCurveTo(0.12 + X, 1.0, 0.04 + X, 0.8);
  sh.quadraticCurveTo(0.0 + X, 0.55, 0.1 + X, 0.26);
  return sh;
}
function cabin(THREE, inset = 0) {
  const X = -2.13, s = new THREE.Shape();
  s.moveTo(0.42 + X, 1.0 + inset);
  s.bezierCurveTo(0.7 + X, 1.3, 0.95 + X, 1.5, 1.45 + X, 1.575 - inset);
  s.lineTo(2.2 + X, 1.57 - inset);
  s.bezierCurveTo(2.55 + X, 1.5, 2.85 + X, 1.2, 3.1 + X, 1.0 + inset);
  s.lineTo(0.42 + X, 1.0 + inset);
  return s;
}
function taper(geo, k = 0.14, top = 0.1) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const f = (1 - k * Math.pow(Math.min(1, Math.abs(x) / 2.2), 3)) * (1 - top * Math.max(0, y - 0.85));
    p.setZ(i, p.getZ(i) * f);
  }
  geo.computeVertexNormals(); return geo;
}
function wheel(THREE, rimCol) {
  const g = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.375, 0.375, 0.24, 40), new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.85 }));
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.04, 12, 40), tire.material); lip.position.y = 0.12; const lip2 = lip.clone(); lip2.position.y = -0.12;
  lip.rotation.x = lip2.rotation.x = Math.PI / 2;
  const rm = new THREE.MeshStandardMaterial({ color: rimCol, metalness: 0.95, roughness: 0.22 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15181a, metalness: 0.6, roughness: 0.4 });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.2, 40), dark);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.025, 10, 40), rm); ring.rotation.x = Math.PI / 2; ring.position.y = 0.105;
  g.add(tire, lip, lip2, disc, ring);
  for (let i = 0; i < 5; i++) { // fem dobbelte eger
    for (const o of [-0.07, 0.07]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.29), rm);
      sp.position.set(0, 0.11, 0.15); sp.rotation.y = 0;
      const arm = new THREE.Group(); arm.add(sp); sp.position.x = o * 0.7; sp.rotation.y = o * 1.2;
      arm.rotation.y = (i / 5) * Math.PI * 2; arm.position.y = 0; g.add(arm);
    }
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.23, 20), rm);
  g.add(hub);
  g.rotation.x = Math.PI / 2; // akslen langs z
  return g;
}

export async function open3D(host, { onClose } = {}) {
  T ||= await import("./vendor/three.module.min.js");
  const { RoomEnvironment } = await import("./vendor/RoomEnvironment.js");
  const THREE = T;
  const W = () => host.clientWidth, H = () => host.clientHeight;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(W(), H());
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  const cam = new THREE.PerspectiveCamera(32, W() / H(), 0.1, 50);
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(3, 6, 4); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 }); scene.add(key, new THREE.HemisphereLight(0xdcebe6, 0x0a1412, 0.5));

  const car = new THREE.Group(); scene.add(car);
  const paint = new THREE.MeshPhysicalMaterial({ color: 0xb9bcbd, metalness: 0.75, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 }); // måneskinsgrå
  const bodyGeo = new THREE.ExtrudeGeometry(body(THREE), { depth: 1.5, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.05, bevelSegments: 6, curveSegments: 24 });
  bodyGeo.translate(0, 0, -0.75); taper(bodyGeo);
  const bodyM = new THREE.Mesh(bodyGeo, paint); bodyM.castShadow = true; car.add(bodyM);
  const glassM = new THREE.MeshPhysicalMaterial({ color: 0x0b1114, metalness: 0.2, roughness: 0.04, clearcoat: 1 });
  const cab = new THREE.Mesh(new THREE.ExtrudeGeometry(cabin(THREE), { depth: 1.34, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.04, bevelSegments: 5, curveSegments: 24 }), glassM);
  cab.geometry.translate(0, 0, -0.67); taper(cab.geometry, 0.05, 0.25); cab.castShadow = true; car.add(cab);
  const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(cabin(THREE, 0.0), { depth: 1.2, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 5, curveSegments: 24 }), paint);
  roof.geometry.translate(0, 0, -0.6); roof.scale.set(1, 1, 1);
  // tag: skær ruderne ud ved at lægge en tynd plade øverst
  const X = -2.13;
  const rs = new THREE.Shape(); rs.moveTo(0.9 + X, 1.45); rs.bezierCurveTo(1.1 + X, 1.55, 1.3 + X, 1.575, 1.45 + X, 1.58); rs.lineTo(2.2 + X, 1.575); rs.bezierCurveTo(2.35 + X, 1.55, 2.5 + X, 1.5, 2.6 + X, 1.42); rs.lineTo(0.9 + X, 1.42);
  const roofM = new THREE.Mesh(new THREE.ExtrudeGeometry(rs, { depth: 1.2, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.04, bevelSegments: 5 }), paint);
  roofM.geometry.translate(0, 0, -0.6); taper(roofM.geometry, 0.05, 0.25); roofM.position.y = 0.025; car.add(roofM);

  const lightW = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdff3ff, emissiveIntensity: 2.2 });
  const lightR = new THREE.MeshStandardMaterial({ color: 0x990000, emissive: 0xff1010, emissiveIntensity: 1.6 });
  const strip = (m, x, y, w, rot = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, w), m); b.position.set(x, y, 0); b.rotation.z = rot; car.add(b); return b; };
  strip(lightW, 2.13 + 0.1, 0.72, 1.0); strip(lightR, -2.13 + 0.06, 0.88, 1.0);
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.3), lightW); hl.position.set(2.2, 0.72, s * 0.62); hl.rotation.y = s * 0.15; car.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.22), lightR); tl.position.set(-2.1, 0.9, s * 0.7); car.add(tl);
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.1), paint); mir.position.set(0.82, 1.06, s * 0.98); car.add(mir);
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.09, 0.05), new THREE.MeshStandardMaterial({ color: 0x151719, roughness: 0.7 })); skirt.position.set(0, 0.3, s * 0.93); car.add(skirt);
    for (const wx of [0.78 - 2.13, 3.55 - 2.13]) { const w0 = wheel(THREE, 0xc9ced1), w = new THREE.Group(); w.add(w0); if (s < 0) w.rotation.y = Math.PI; w.position.set(wx, 0.375, s * 0.8); car.add(w); }
  }
  car.children.forEach((c) => c.castShadow = true);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 64), new THREE.ShadowMaterial({ opacity: 0.35 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

  let yaw = -0.7, pitch = 0.14, vel = 0, drag = false, lx = 0, ly = 0, idle = 0, run = true;
  const place = () => {
    const d = (W() / H() < 1 ? 9 : 6.4);
    car.rotation.y = yaw; cam.position.set(0, 0.9 + Math.sin(pitch) * d, Math.cos(pitch) * d);
    cam.lookAt(0, 0.7, 0); cam.aspect = W() / H(); cam.updateProjectionMatrix();
  };
  const el = renderer.domElement; el.style.touchAction = "none"; el.style.cursor = "grab";
  el.addEventListener("pointerdown", (e) => { drag = true; lx = e.clientX; ly = e.clientY; idle = 0; el.setPointerCapture(e.pointerId); el.style.cursor = "grabbing"; });
  el.addEventListener("pointermove", (e) => { if (!drag) return; vel = (e.clientX - lx) * 0.008; yaw += vel; pitch = Math.max(0.02, Math.min(0.9, pitch + (e.clientY - ly) * 0.004)); lx = e.clientX; ly = e.clientY; });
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
