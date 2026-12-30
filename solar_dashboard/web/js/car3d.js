// 3D-ID.3 bygget som en 3D-form ud fra omridset af bilens eget billede (img/id3.png); billedet ligger på siderne.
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
  OUT = { w: 900, h: 387 }; // billedets størrelse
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
  const wx = (px) => (px - OUT.w / 2) * s, wy = (py) => (OUT.h - py) * s;
  // højde pr. søjle i billedet (oversiden af silhuetten) → karosseriets tagprofil
  const cv = document.createElement("canvas"); cv.width = OUT.w; cv.height = OUT.h;
  const cx = cv.getContext("2d", { willReadFrequently: true }); cx.drawImage(tex.image, 0, 0);
  const px = cx.getImageData(0, 0, OUT.w, OUT.h).data;
  const topPx = new Array(OUT.w).fill(null), botPx = new Array(OUT.w).fill(null);
  for (let c = 0; c < OUT.w; c++) {
    for (let r = 0; r < OUT.h; r++) if (px[(r * OUT.w + c) * 4 + 3] > 128) { topPx[c] = r; break; }
    for (let r = OUT.h - 1; r >= 0; r--) if (px[(r * OUT.w + c) * 4 + 3] > 128) { botPx[c] = r; break; }
  }
  const c0 = topPx.findIndex((v) => v != null), c1 = OUT.w - 1 - [...topPx].reverse().findIndex((v) => v != null);
  const N = 110, M = 44, pos = [], idx = [];
  const ss = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i <= N; i++) {
    const col = Math.round(c0 + (c1 - c0) * (i / N)), cc = Math.min(c1 - 2, Math.max(c0 + 2, col));
    const sm = (arr) => { let t = 0, n = 0; for (let d = -3; d <= 3; d++) { const v = arr[Math.min(c1, Math.max(c0, cc + d))]; if (v != null) { t += v; n++; } } return t / n; };
    const x = wx(cc), yt = wy(sm(topPx) + 5), yb = Math.max(0.17, wy(sm(botPx) - 6));
    const u = (cc - c0) / (c1 - c0); // 0 = næse, 1 = hæk
    const endF = Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, 1 - u / 0.13), 2))) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (u - 0.9) / 0.1), 3)));
    const Wd = 0.9 * (0.35 + 0.65 * endF);
    for (let j = 0; j < M; j++) {
      const th = (j / M) * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th), n = Math.sin(th) < 0 ? 12 : 5;
      const zz = Math.sign(c) * Math.pow(Math.abs(c), 2 / n), yy = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n);
      const g = 1 - 0.34 * Math.pow(Math.max(0, (yy + 0.1) / 1.1), 2) * (1 + 0.6 * (1 - ss(0, 0.35, (yt - yb))));
      pos.push(x, (yt + yb) / 2 + ((yt - yb) / 2) * yy, Wd * zz * g * (0.12 + 0.88 * endF));
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const a = i * M + j, b2 = i * M + ((j + 1) % M), c2 = (i + 1) * M + j, d = (i + 1) * M + ((j + 1) % M);
    idx.push(a, c2, b2, b2, c2, d);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const mkMat = (base, tint = 1) => {
    const m = new THREE.MeshPhysicalMaterial({ color: base, metalness: 0.12, roughness: 0.5, clearcoat: 0.6, clearcoatRoughness: 0.2 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.photoMap = { value: tex }; sh.uniforms.dims = { value: new THREE.Vector2(L, Hh) };
      sh.vertexShader = "varying vec3 vOP; varying vec3 vON;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vOP = position; vON = normal;");
      sh.fragmentShader = "uniform sampler2D photoMap; uniform vec2 dims; varying vec3 vOP; varying vec3 vON; vec3 photoGlow;\n" + sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += photoGlow;").replace("#include <map_fragment>", `
        vec4 tx = texture2D(photoMap, vec2(vOP.x / dims.x + 0.5, vOP.y / dims.y));
        float side = smoothstep(0.18, 0.5, abs(vON.z));
        float ph = side * tx.a * ${tint.toFixed(2)};
        diffuseColor.rgb = mix(diffuseColor.rgb, tx.rgb, ph);
        photoGlow = tx.rgb * ph * 0.55;
        float glass = smoothstep(0.15, 0.4, vON.y) * (step(-1.22, vOP.x) * step(vOP.x, -0.12) + step(1.42, vOP.x) * step(vOP.x, 2.0)) * step(0.55, vOP.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.02, 0.025), glass * (1.0 - side));
        float rr = smoothstep(0.45, 0.8, vON.x) * step(1.75, vOP.x);
        float ff = smoothstep(0.45, 0.8, -vON.x) * step(vOP.x, -1.75);
        float rz = abs(vOP.z);
        // bagende: rude, lysbånd, kofanger
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.015, 0.02, 0.025), rr * smoothstep(1.2, 1.28, vOP.y));
        float tl = rr * smoothstep(1.02, 1.05, vOP.y) * (1.0 - smoothstep(1.16, 1.2, vOP.y)) * (1.0 - smoothstep(0.62, 0.74, rz));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.02, 0.02), tl); photoGlow += vec3(1.1, 0.05, 0.05) * tl;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.17, 0.18), rr * (1.0 - smoothstep(0.78, 0.9, vOP.y)));
        // forenden: lygter, grill, kofanger
        float hl = ff * smoothstep(0.84, 0.88, vOP.y) * (1.0 - smoothstep(0.98, 1.02, vOP.y)) * smoothstep(0.1, 0.2, rz) * (1.0 - smoothstep(0.7, 0.8, rz));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.98, 1.0), hl); photoGlow += vec3(0.9, 0.95, 1.0) * hl;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.07, 0.08), ff * (1.0 - smoothstep(0.55, 0.7, vOP.y)));
        float lg = ff * (1.0 - smoothstep(0.0, 0.06, length(vec2(vOP.z, vOP.y - 0.86))));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.3, 0.6), lg);
      `);
    };
    return m;
  };
  const car = new THREE.Group(); scene.add(car);
  const bodyMat = mkMat(0xa9acae);
  const m = new THREE.Mesh(geo, bodyMat); m.castShadow = true; car.add(m);
  // hjul: cylindre i billedets hjulplacering; fladerne får billedets fælge
  const wheelMat = mkMat(0x0d0e0f);
  for (const [cx0, cy0, rad] of [[130, 285, 104], [745, 285, 104]]) for (const sz of [-1, 1]) {
    const g = new THREE.CylinderGeometry(rad * s, rad * s, 0.24, 48); g.rotateX(Math.PI / 2); g.translate(wx(cx0), wy(cy0), sz * 0.5);
    const wm = new THREE.Mesh(g, wheelMat); wm.castShadow = true; car.add(wm);
  }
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
  state = { setYaw(v) { yaw = v; idle = -999; }, dispose() { run = false; ro.disconnect(); renderer.dispose(); renderer.domElement.remove(); } };
  return state;
}
export function setYaw(v) { state?.setYaw(v); }
export function close3D() { state?.dispose(); state = null; }
