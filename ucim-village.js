/* Vesnička: odměna za naučené věci, pro každý předmět zvlášť. Skutečné 3D (three.js), plovoucí ostrov v izometrii.
   Stav: learn_maps.village = [{ k, x, y }]. Kameny počítá ucim.js. */
(function () {
  "use strict";
  const N = 6, WATER = ["0,4", "0,5", "1,5"];
  /* [klíč, název, cena v kamenech] */
  const SHOP = [["zahon", "Záhonek", 1], ["strom", "Strom", 2], ["lampa", "Lucerna", 2], ["studna", "Studna", 4], ["domek", "Domek", 5], ["stanek", "Stánek", 6], ["kasna", "Kašna", 8], ["mlyn", "Větrný mlýn", 10], ["knihovna", "Knihovna", 15], ["hvezdarna", "Hvězdárna", 20], ["vez", "Zámecká věž", 30]];
  const freeTiles = (built) => {
    const taken = new Set([...WATER, "2,2", ...built.map((b) => b.x + "," + b.y)]);
    const out = [];
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if (!taken.has(x + "," + y)) out.push({ x, y });
    return out.sort((a, b) => Math.hypot(a.x - 2.5, a.y - 2.5) - Math.hypot(b.x - 2.5, b.y - 2.5));
  };

  /* barvy ostrova: louka, podzim, sníh, levandule */
  const GRASS = [["#63c46a", "#6fd074", "#4fae5c"], ["#d9a441", "#e6b550", "#c4782f"], ["#dfe9f7", "#eef5ff", "#a9c4e0"], ["#9d86d6", "#ab96e0", "#7d63bd"]];
  let THREE = null;
  const load = async () => (THREE = THREE || (await import("./vendor/three.module.min.js")));

  /* ---------- stavební kameny ---------- */
  const mats = new Map();
  function mat(color, glow) {
    const key = color + (glow ? "g" : "");
    if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.75, flatShading: true, ...(glow ? { emissive: color, emissiveIntensity: glow } : {}) }));
    return mats.get(key);
  }
  function mesh(geo, color, x, y, z, parent, glow) {
    const m = new THREE.Mesh(geo, mat(color, glow));
    m.position.set(x, y, z); m.castShadow = !glow; m.receiveShadow = true;
    parent.add(m); return m;
  }
  const box = (p, w, h, d, c, x = 0, y = 0, z = 0, glow) => mesh(new THREE.BoxGeometry(w, h, d), c, x, y + h / 2, z, p, glow);
  const cyl = (p, rt, rb, h, c, x = 0, y = 0, z = 0, seg = 10) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), c, x, y + h / 2, z, p);
  const ball = (p, r, c, x, y, z, detail = 1, glow) => mesh(new THREE.IcosahedronGeometry(r, detail), c, x, y, z, p, glow);
  const roof = (p, r, h, c, y, seg = 4) => { const m = mesh(new THREE.ConeGeometry(r, h, seg), c, 0, y + h / 2, 0, p); if (seg === 4) m.rotation.y = Math.PI / 4; return m; };

  const BUILD = {
    zahon(g) {
      box(g, 0.72, 0.08, 0.72, "#7a4b32");
      const cs = ["#ff6f91", "#ffd166", "#c792ff", "#ff9f5a"];
      for (let i = 0; i < 9; i++) { const x = (i % 3 - 1) * 0.22, z = (Math.floor(i / 3) - 1) * 0.22; cyl(g, 0.012, 0.012, 0.14, "#3f9d5a", x, 0.08, z, 5); ball(g, 0.06, cs[i % 4], x, 0.25, z, 0); }
    },
    strom(g, anim, seed) {
      cyl(g, 0.06, 0.09, 0.32, "#8a5a3b");
      const c = ["#35b07a", "#4cc4a0", "#f2b63d", "#e86f9a"][seed % 4];
      const top = new THREE.Group(); g.add(top);
      ball(top, 0.27, c, 0, 0.55, 0); ball(top, 0.19, c, 0.13, 0.76, 0.05); ball(top, 0.16, c, -0.14, 0.72, -0.05);
      anim.push((t) => { top.rotation.z = Math.sin(t * 1.2 + seed) * 0.035; });
    },
    lampa(g, anim, seed) {
      cyl(g, 0.09, 0.13, 0.08, "#4a4466"); cyl(g, 0.025, 0.035, 0.6, "#4a4466", 0, 0.08, 0, 6);
      const l = ball(g, 0.11, "#ffd874", 0, 0.76, 0, 1, 1.1); roof(g, 0.15, 0.1, "#4a4466", 0.84, 6);
      anim.push((t) => { l.scale.setScalar(1 + Math.sin(t * 3 + seed) * 0.05); });
    },
    studna(g) {
      cyl(g, 0.25, 0.27, 0.22, "#a9a4bd"); cyl(g, 0.19, 0.19, 0.02, "#3fc7e8", 0, 0.215, 0);
      box(g, 0.05, 0.48, 0.05, "#8a5a3b", -0.21, 0.2); box(g, 0.05, 0.48, 0.05, "#8a5a3b", 0.21, 0.2);
      roof(g, 0.38, 0.22, "#d9573f", 0.66);
    },
    domek(g, anim, seed) {
      const wall = ["#ffe0b5", "#ffd3dd", "#d9e8ff", "#e4f5d0"][seed % 4], top = ["#d9573f", "#8b5cf6", "#2f8fd8", "#e8833a"][seed % 4];
      box(g, 0.66, 0.05, 0.66, "#9b93ad"); box(g, 0.56, 0.4, 0.56, wall, 0, 0.05);
      roof(g, 0.52, 0.36, top, 0.45);
      box(g, 0.09, 0.24, 0.09, "#8f6a5a", 0.16, 0.55, -0.12);
      box(g, 0.14, 0.23, 0.02, "#7a4b32", -0.08, 0.05, 0.285);
      box(g, 0.13, 0.12, 0.02, "#ffd874", 0.14, 0.18, 0.285, 0.9); box(g, 0.02, 0.12, 0.14, "#ffd874", 0.285, 0.18, 0, 0.9);
      const smoke = [0, 1, 2].map(() => ball(g, 0.055, "#f4efff", 0.16, 0.9, -0.12, 0));
      anim.push((t) => smoke.forEach((s, i) => { const k = (t * 0.35 + i / 3 + seed * 0.17) % 1; s.position.set(0.16 + k * 0.12, 0.9 + k * 0.5, -0.12); s.scale.setScalar(Math.sin(k * Math.PI) * 1.2 + 0.01); }));
    },
    stanek(g) {
      box(g, 0.66, 0.24, 0.36, "#a86f45", 0, 0, 0.05);
      [-0.3, 0.3].forEach((x) => box(g, 0.05, 0.62, 0.05, "#8a5a3b", x, 0, -0.14));
      for (let i = 0; i < 6; i++) { const s = box(g, 0.12, 0.05, 0.52, i % 2 ? "#fff6ea" : "#ef5d7a", -0.3 + i * 0.12, 0.6, 0.02); s.rotation.x = 0.22; }
      ["#ff9f5a", "#ffd166", "#6ed37c", "#ff6f91"].forEach((c, i) => ball(g, 0.065, c, -0.23 + i * 0.15, 0.3, 0.08, 0));
    },
    kasna(g, anim) {
      cyl(g, 0.4, 0.42, 0.13, "#c9c4dd", 0, 0, 0, 14); cyl(g, 0.34, 0.34, 0.02, "#3fc7e8", 0, 0.125, 0, 14);
      cyl(g, 0.06, 0.09, 0.36, "#c9c4dd"); cyl(g, 0.17, 0.08, 0.07, "#c9c4dd", 0, 0.42, 0);
      const drops = Array.from({ length: 14 }, () => ball(g, 0.028, "#9be8ff", 0, 0.5, 0, 0, 0.5));
      anim.push((t) => drops.forEach((d, i) => { const k = (t * 0.9 + i / 14) % 1, a = i * 2.4; d.position.set(Math.cos(a) * k * 0.27, 0.5 + Math.sin(k * Math.PI) * 0.22 - k * 0.34, Math.sin(a) * k * 0.27); }));
    },
    mlyn(g, anim) {
      cyl(g, 0.22, 0.32, 0.78, "#fff1dc", 0, 0, 0, 8); roof(g, 0.29, 0.28, "#d9573f", 0.78, 8);
      box(g, 0.13, 0.2, 0.03, "#7a4b32", 0, 0, 0.3); box(g, 0.1, 0.1, 0.03, "#ffd874", 0, 0.42, 0.26, 0.9);
      const rotor = new THREE.Group(); rotor.position.set(0, 0.74, 0.3); g.add(rotor);
      ball(rotor, 0.06, "#4a4466", 0, 0, 0.02, 0);
      for (let i = 0; i < 4; i++) { const arm = new THREE.Group(); arm.rotation.z = (i * Math.PI) / 2; rotor.add(arm); box(arm, 0.025, 0.48, 0.02, "#8a5a3b"); box(arm, 0.13, 0.32, 0.015, "#f7ecff", 0.07, 0.14); }
      anim.push((t) => { rotor.rotation.z = t * 0.9; });
    },
    knihovna(g) {
      box(g, 0.86, 0.08, 0.76, "#c9c4dd"); box(g, 0.72, 0.5, 0.52, "#f3e3c8", 0, 0.08, -0.06);
      [-0.3, -0.1, 0.1, 0.3].forEach((x) => cyl(g, 0.035, 0.04, 0.46, "#fff9ef", x, 0.08, 0.27, 8));
      box(g, 0.86, 0.07, 0.72, "#8b5cf6", 0, 0.56); const r = roof(g, 0.6, 0.26, "#7443de", 0.63); r.scale.z = 0.82;
      box(g, 0.14, 0.26, 0.02, "#7a4b32", 0, 0.08, 0.21); [-0.21, 0.21].forEach((x) => box(g, 0.1, 0.18, 0.02, "#ffd874", x, 0.24, 0.21, 0.9));
    },
    hvezdarna(g, anim) {
      cyl(g, 0.36, 0.4, 0.46, "#dfe4ff", 0, 0, 0, 12); cyl(g, 0.39, 0.39, 0.05, "#8b83b8", 0, 0.46, 0, 12);
      const head = new THREE.Group(); head.position.y = 0.5; g.add(head);
      mesh(new THREE.SphereGeometry(0.33, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), "#2fb9b0", 0, 0, 0, head);
      const tube = cyl(head, 0.06, 0.08, 0.44, "#4a4466", 0, 0.14, 0.04); tube.position.set(0, 0.28, 0.2); tube.rotation.x = 0.85;
      box(g, 0.13, 0.22, 0.03, "#7a4b32", 0, 0, 0.385);
      anim.push((t) => { head.rotation.y = Math.sin(t * 0.25) * 1.2; });
    },
    vez(g, anim) {
      box(g, 0.74, 0.16, 0.74, "#a9a4bd"); cyl(g, 0.25, 0.29, 1.05, "#efe8ff", 0, 0.16, 0, 8);
      cyl(g, 0.33, 0.29, 0.14, "#c9c4dd", 0, 1.16, 0, 8); roof(g, 0.34, 0.52, "#e24f7c", 1.3, 8);
      [[0.5, 0.27], [0.88, 0.265]].forEach(([y, z]) => box(g, 0.09, 0.15, 0.03, "#ffd874", 0, y, z, 0.9));
      cyl(g, 0.012, 0.012, 0.3, "#4a4466", 0, 1.8, 0, 5);
      const flag = box(g, 0.24, 0.13, 0.015, "#ffd166", 0.13, 1.95);
      anim.push((t) => { flag.rotation.y = Math.sin(t * 3) * 0.35; });
      [-0.3, 0.3].forEach((x) => { cyl(g, 0.09, 0.1, 0.52, "#efe8ff", x, 0.16, 0.26, 8); const c = mesh(new THREE.ConeGeometry(0.13, 0.22, 8), "#e24f7c", x, 0.79, 0.26, g); c.castShadow = true; });
    },
  };

  /* Skřítek: kulaté tělíčko, velké oči, lístek na hlavě. */
  function sprite(color) {
    const g = new THREE.Group();
    const b = ball(g, 0.12, color, 0, 0.13, 0, 2); b.scale.y = 1.1;
    [-0.045, 0.045].forEach((x) => { ball(g, 0.035, "#ffffff", x, 0.17, 0.095, 1, 0.3); ball(g, 0.018, "#26213f", x, 0.17, 0.127, 1); });
    const leaf = ball(g, 0.045, "#6ed37c", 0.02, 0.28, 0, 0); leaf.scale.set(1.3, 0.4, 0.8); leaf.rotation.z = 0.5;
    return g;
  }

  function lights(scene) {
    scene.add(new THREE.HemisphereLight("#cfe0ff", "#4a3566", 1.9));
    const sun = new THREE.DirectionalLight("#fff0d0", 2.4);
    sun.position.set(5, 9, 3); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 });
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
    scene.add(sun);
  }
  const at = (x, y) => [x - (N - 1) / 2, y - (N - 1) / 2];

  function island(scene, anim, theme = 0) {
    const [g1, g2, tuft] = GRASS[theme] || GRASS[0];
    const g = new THREE.Group(); scene.add(g);
    const rnd = (a, b) => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) {
      const [px, pz] = at(x, y), water = WATER.includes(x + "," + y);
      if (water) {
        box(g, 1, 0.18, 1, "#2a86b8", px, -0.3, pz);
        const w = box(g, 1, 0.04, 1, "#49d0ee", px, -0.12, pz, 0.25);
        anim.push((t) => { w.position.y = -0.1 + Math.sin(t * 1.6 + x + y) * 0.012; });
      } else {
        box(g, 0.995, 0.3, 0.995, (x + y) % 2 ? g1 : g2, px, -0.3, pz);
        for (let i = 0; i < 3; i++) { const r = rnd(x * 7 + i, y * 5 + i); if (r > 0.45) ball(g, 0.03, r > 0.85 ? "#ffe27a" : tuft, px + (rnd(i, x + y * 9) - 0.5) * 0.85, 0.01, pz + (rnd(y + i * 3, x) - 0.5) * 0.85, 0); }
      }
      box(g, 1, 0.32, 1, "#a86c4a", px, -0.62, pz);
      const edge = Math.min(x, y, N - 1 - x, N - 1 - y);
      box(g, 0.96, 0.3 + edge * 0.5 + rnd(x, y) * 0.55, 0.96, "#7a4d52", px, -0.62, pz).position.y = -0.62 - (0.3 + edge * 0.5 + rnd(x, y) * 0.55) / 2;
      if (edge === 0 && rnd(y, x) > 0.5) ball(g, 0.14 + rnd(x, x + y) * 0.1, "#94808f", px + (x === N - 1 ? 0.45 : x === 0 ? -0.45 : 0), -0.62, pz + (y === N - 1 ? 0.45 : y === 0 ? -0.45 : 0), 0);
    }
    // vodopád z jezírka přes okraj
    const [wx, wz] = at(0, 5);
    const foam = Array.from({ length: 26 }, (_, i) => box(g, 0.05, 0.22, 0.14, i % 3 ? "#7fe0f7" : "#ffffff", wx - 0.53, 0, wz - 0.35 + (i % 6) * 0.14, 0.5));
    anim.push((t) => foam.forEach((f, i) => { const k = (t * 0.55 + i * 0.137) % 1; f.position.y = -0.15 - k * 2.3; f.scale.setScalar(1 - k * 0.75); }));
    // výchozí stan uprostřed, ať ostrov není prázdný
    const tent = new THREE.Group(); const [tx, tz] = at(2, 2); tent.position.set(tx, 0, tz); g.add(tent);
    roof(tent, 0.42, 0.5, "#ff9f5a", 0); box(tent, 0.13, 0.19, 0.02, "#5a3550", 0, 0, 0.27).rotation.x = -0.45;
    // ostrůvky a mráčky okolo
    [[-4.6, -1.6, -1.5], [3.4, -1.2, -4.6], [4.6, -2.6, 2.2]].forEach(([x, y, z], i) => {
      const s = new THREE.Group(); s.position.set(x, y, z); scene.add(s);
      cyl(s, 0.42, 0.36, 0.14, g2, 0, 0, 0, 7); const c = mesh(new THREE.ConeGeometry(0.36, 0.7, 7), "#7a4d52", 0, -0.35, 0, s); c.rotation.x = Math.PI;
      BUILD.strom(s, anim, i + 1); s.children[s.children.length - 1].position.y += 0.1;
      anim.push((t) => { s.position.y = y + Math.sin(t * 0.7 + i * 2) * 0.14; });
    });
    [[-5.2, 1.4, -5.2, 1], [5.6, -2.2, -2.4, 0.7], [-2, -3.6, 4.6, 0.8]].forEach(([x, y, z, k], i) => {
      const c = new THREE.Group(); c.position.set(x, y, z); c.scale.setScalar(k); scene.add(c);
      [[0, 0, 0.3], [0.32, -0.04, 0.22], [-0.3, -0.05, 0.2]].forEach(([a, b, r]) => { ball(c, r, "#e9e4ff", a, b, 0, 1, 0.25); });
      anim.push((t) => { c.position.x = x + Math.sin(t * 0.12 + i * 2) * 0.7; });
    });
  }

  function building(b, anim, i) {
    const g = new THREE.Group(); const [px, pz] = at(b.x, b.y); g.position.set(px, 0, pz);
    (BUILD[b.k] || BUILD.strom)(g, anim, i);
    return g;
  }

  function camera(w, h, half, angle, lift) {
    const aspect = w / h, hh = Math.max(half * 0.8, half / aspect);
    const cam = new THREE.OrthographicCamera(-hh * aspect, hh * aspect, hh, -hh, 0.1, 60);
    cam.position.set(Math.sin(angle) * 14, 11.5, Math.cos(angle) * 14); cam.lookAt(0, lift, 0);
    return cam;
  }
  function renderer(w, h) {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); r.setSize(w, h, false);
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    return r;
  }

  /* ---------- obrázky do obchodu a na úvodní kartu (jeden společný renderer) ---------- */
  let shot = null;
  function picture(fill, w, h, half, lift) {
    shot = shot || renderer(w, h); shot.setSize(w, h, false);
    const scene = new THREE.Scene(); lights(scene); fill(scene);
    shot.render(scene, camera(w, h, half, Math.PI / 4, lift));
    const url = shot.domElement.toDataURL();
    scene.traverse((o) => o.geometry && o.geometry.dispose());
    return url;
  }
  async function thumbs() {
    await load();
    return Object.fromEntries(SHOP.map(([k]) => [k, picture((s) => BUILD[k](s, [], 1), 130, 130, k === "vez" ? 1.25 : 0.75, k === "vez" ? 0.95 : 0.42)]));
  }
  async function snapshot(built, theme) {
    await load();
    return picture((s) => { island(s, [], theme); built.forEach((b, i) => s.add(building(b, [], i))); }, 360, 300, 4.1, -0.5);
  }

  /* ---------- živá scéna ---------- */
  async function mount(host, getBuilt, onTile, theme) {
    await load();
    const r = renderer(host.clientWidth, host.clientHeight);
    r.domElement.setAttribute("aria-label", "3D vesnička, tažením se otáčí");
    host.replaceChildren(r.domElement);
    const scene = new THREE.Scene(); lights(scene);
    const anim = [], still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    island(scene, anim, theme);
    let angle = Math.PI / 4, cam, picking = false, dead = false, frame = 0;
    const items = new THREE.Group(), marks = new THREE.Group(), fx = new THREE.Group(); scene.add(items, marks, fx);
    let liveAnim = [], dropping = [];

    function fit() {
      r.setSize(host.clientWidth, host.clientHeight, false);
      cam = camera(host.clientWidth, host.clientHeight, host.clientWidth < 600 ? 4.3 : 5, angle, -0.6);
    }
    function refresh(fresh) {
      items.clear(); marks.clear(); liveAnim = [];
      const built = getBuilt();
      built.forEach((b, i) => {
        const g = building(b, liveAnim, i); g.userData = { x: b.x, y: b.y, index: i }; items.add(g);
        if (b === fresh) { g.position.y = 2.5; dropping.push({ g, v: 0 }); }
        if (b.k === "domek") {
          const s = sprite(["#b57bff", "#ff8a65", "#4fc3f7", "#ff6fa5"][i % 4]); items.add(s);
          const [px, pz] = at(b.x, b.y);
          liveAnim.push((t) => { const a = t * 0.5 + i * 2; s.position.set(px + Math.cos(a) * 0.46, Math.abs(Math.sin(t * 4 + i)) * 0.1, pz + Math.sin(a) * 0.46); s.rotation.y = -a; });
        }
      });
      const hero = sprite("#ffc83d"); items.add(hero);
      liveAnim.push((t) => { const [px, pz] = at(2, 2); hero.position.set(px + 0.48, Math.abs(Math.sin(t * 2.5)) * 0.12, pz + 0.38); hero.rotation.y = Math.sin(t * 0.6); });
      if (picking) freeTiles(built).forEach((f) => {
        const [px, pz] = at(f.x, f.y);
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.04, 0.82), new THREE.MeshBasicMaterial({ color: "#fff7a8", transparent: true, opacity: 0.55 }));
        m.position.set(px, 0.05, pz); m.userData = f; marks.add(m);
      });
      if (still) draw(0);
    }
    function sparkle(x, z) {
      for (let i = 0; i < 24; i++) {
        const c = ["#ffd166", "#ff6f91", "#7fe0f7", "#c792ff"][i % 4], m = ball(fx, 0.05, c, x, 0.2, z, 0, 0.8);
        const a = (i / 24) * Math.PI * 2, s = 0.02 + (i % 5) * 0.006;
        m.userData = { vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 0.07 + (i % 3) * 0.02 };
      }
    }
    let last = 0;
    function draw(ms) {
      const t = ms / 1000, dt = Math.min((ms - last) / 16.7 || 1, 3); last = ms;
      [...anim, ...liveAnim].forEach((f) => f(t));
      dropping = dropping.filter((d) => { d.v -= 0.012 * dt; d.g.position.y += d.v * dt; if (d.g.position.y > 0) return true; d.g.position.y = 0; sparkle(d.g.position.x, d.g.position.z); return false; });
      [...fx.children].forEach((p) => { const u = p.userData; u.vy -= 0.006 * dt; p.position.x += u.vx * dt; p.position.y += u.vy * dt; p.position.z += u.vz * dt; if (p.position.y < -1.5) { fx.remove(p); p.geometry.dispose(); } });
      marks.children.forEach((m) => { m.position.y = 0.06 + Math.sin(t * 4) * 0.025; });
      r.render(scene, cam);
    }
    function loop(ms) { if (dead) return; if (!host.isConnected) return api.destroy(); draw(ms); frame = requestAnimationFrame(loop); }

    let down = null;
    const ray = new THREE.Raycaster(), pt = new THREE.Vector2();
    r.domElement.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY, a: angle, moved: false }; r.domElement.setPointerCapture(e.pointerId); });
    r.domElement.addEventListener("pointermove", (e) => {
      if (!down) return;
      const dx = e.clientX - down.x;
      if (Math.abs(dx) > 6 || Math.abs(e.clientY - down.y) > 6) down.moved = true;
      if (down.moved) { angle = down.a - dx * 0.008; fit(); if (still) draw(0); }
    });
    r.domElement.addEventListener("pointercancel", () => { down = null; });
    r.domElement.addEventListener("pointerup", (e) => {
      const d = down; down = null; if (!d || d.moved) return;
      const box2 = r.domElement.getBoundingClientRect();
      pt.set(((e.clientX - box2.left) / box2.width) * 2 - 1, -((e.clientY - box2.top) / box2.height) * 2 + 1);
      ray.setFromCamera(pt, cam);
      let o = ray.intersectObjects(picking ? marks.children : items.children, true)[0]?.object;
      while (o && o.userData.x == null) o = o.parent;
      onTile(o ? o.userData : null, picking);
    });
    const onResize = () => { fit(); if (still) draw(0); };
    addEventListener("resize", onResize);
    const api = {
      refresh,
      pick(v) { picking = v; refresh(); },
      turn(dir) { angle += (dir * Math.PI) / 2; fit(); if (still) draw(0); },
      destroy() { if (dead) return; dead = true; cancelAnimationFrame(frame); removeEventListener("resize", onResize); r.dispose(); r.forceContextLoss(); },
    };
    fit(); refresh();
    if (still) draw(0); else frame = requestAnimationFrame(loop);
    return api;
  }

  window.UcimVillage = { SHOP, THEMES: GRASS.length, freeTiles, mount, thumbs, snapshot };
})();
