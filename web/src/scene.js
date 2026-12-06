import * as THREE from 'three';

/**
 * The living backdrop: aurora sky, stars, a rolling sea, an iceberg, snow,
 * and a 3D version of the Penguin Buddy sticker that reacts to what you do.
 */
export function createScene(canvas, { quality = 'high', theme = 'night', reducedMotion = false } = {}) {
  const low = quality === 'low';
  const dpr = window.devicePixelRatio || 1;
  // The sky and sea are full-screen shaders, so resolution is the main cost: keep it modest.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !low && dpr < 1.5, powerPreference: 'high-performance' });
  let pixelRatio = low ? 0.75 : Math.min(dpr, 1.25);
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const fogColor = new THREE.Color();
  scene.fog = new THREE.FogExp2(0x061026, 0.035);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
  camera.position.set(0, 1.6, 6);

  // ---------------------------------------------------------------- lights
  const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x0b1f3a, 1.15);
  const sun = new THREE.DirectionalLight(0xffffff, 1.7);
  sun.position.set(3, 6, 5);
  const rim = new THREE.DirectionalLight(0x7dd3fc, 1.4);
  rim.position.set(-5, 3, -4);
  scene.add(hemi, sun, rim);

  // ---------------------------------------------------------------- sky + aurora
  const skyUniforms = { uTime: { value: 0 }, uNight: { value: 1 }, uAurora: { value: 1 } };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(120, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms,
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform float uTime; uniform float uNight; uniform float uAurora;
        varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
        void main() {
          float y = vDir.y;
          vec3 nightTop = vec3(0.008, 0.02, 0.07), nightHor = vec3(0.03, 0.11, 0.2);
          vec3 dayTop = vec3(0.32, 0.6, 0.94), dayHor = vec3(0.86, 0.94, 1.0);
          vec3 col = mix(mix(dayHor, nightHor, uNight), mix(dayTop, nightTop, uNight), smoothstep(-0.05, 0.6, y));
          float az = atan(vDir.x, vDir.z);
          float curtain = fbm(vec2(az * 2.2 + uTime * 0.03, uTime * 0.05));
          float center = 0.3 + 0.1 * sin(az * 2.0 + uTime * 0.12) + 0.12 * (curtain - 0.5);
          float band = smoothstep(0.17, 0.0, abs(y - center));
          float streaks = fbm(vec2(az * 22.0 + uTime * 0.25, y * 2.0 - uTime * 0.05));
          float a = band * (0.35 + streaks) * smoothstep(-0.02, 0.2, y);
          vec3 green = vec3(0.2, 1.0, 0.62), violet = vec3(0.55, 0.32, 1.0), cyan = vec3(0.3, 0.85, 1.0);
          vec3 aur = mix(green, violet, smoothstep(center - 0.05, center + 0.15, y));
          aur = mix(aur, cyan, 0.25 + 0.25 * sin(az * 3.0 + uTime * 0.2));
          col += aur * a * uAurora * (0.12 + 0.88 * uNight) * 0.9;
          gl_FragColor = vec4(col, 1.0);
        }`
    })
  );
  scene.add(sky);

  // ---------------------------------------------------------------- stars
  const starGeo = new THREE.BufferGeometry();
  const starCount = low ? 600 : 1600;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 0.95);
    starPos.set([Math.sin(ph) * Math.cos(th) * 100, Math.cos(ph) * 100 + 2, Math.sin(ph) * Math.sin(th) * 100], i * 3);
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.85, fog: false, depthWrite: false });
  scene.add(new THREE.Points(starGeo, starMat));

  // ---------------------------------------------------------------- sea
  const seaUniforms = {
    uTime: { value: 0 }, uCam: { value: new THREE.Vector3() },
    uDeep: { value: new THREE.Color(0x041a2e) }, uShallow: { value: new THREE.Color(0x0e4a6e) }, uHorizon: { value: new THREE.Color(0x08213a) }
  };
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 240, low ? 80 : 160, low ? 80 : 160),
    new THREE.ShaderMaterial({
      uniforms: seaUniforms,
      vertexShader: /* glsl */`
        uniform float uTime; varying float vH; varying vec3 vWorld;
        void main() {
          vec3 p = position;
          float h = sin(p.x * 0.35 + uTime * 0.8) * 0.09 + sin(p.y * 0.42 + uTime * 0.6) * 0.08
                  + sin((p.x + p.y) * 0.9 + uTime * 1.3) * 0.035;
          p.z += h; vH = h;
          vec4 w = modelMatrix * vec4(p, 1.0); vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uDeep, uShallow, uHorizon, uCam; varying float vH; varying vec3 vWorld;
        void main() {
          float d = length(vWorld.xz - uCam.xz);
          vec3 c = mix(uDeep, uShallow, smoothstep(-0.12, 0.17, vH));
          vec3 v = normalize(uCam - vWorld);
          c = mix(c, uHorizon, pow(1.0 - max(v.y, 0.0), 3.0) * 0.75);
          c += vec3(0.6, 0.9, 1.0) * smoothstep(0.13, 0.2, vH) * 0.12;
          c = mix(c, uHorizon, smoothstep(12.0, 70.0, d));
          gl_FragColor = vec4(c, 1.0);
        }`
    })
  );
  sea.rotation.x = -Math.PI / 2;
  scene.add(sea);

  // ---------------------------------------------------------------- the stage (iceberg + penguin), moves per page
  const stage = new THREE.Group();
  scene.add(stage);

  const iceMat = new THREE.MeshStandardMaterial({ color: 0xe8f7ff, roughness: 0.35, metalness: 0.0, flatShading: true, emissive: 0x0b2a44, emissiveIntensity: 0.25 });
  const icebergGeo = new THREE.CylinderGeometry(1.55, 2.05, 1.3, 10, 3);
  jitter(icebergGeo, 0.12, (v) => v.y > 0.6); // keep the top fairly flat
  const iceberg = new THREE.Mesh(icebergGeo, iceMat);
  iceberg.position.y = -0.05;
  stage.add(iceberg);

  const foam = new THREE.Mesh(
    new THREE.RingGeometry(2.0, 2.5, 48),
    new THREE.MeshBasicMaterial({ color: 0xcff4ff, transparent: true, opacity: 0.35, depthWrite: false })
  );
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = 0.03;
  stage.add(foam);

  // little floating ice chunks
  const chunks = [];
  for (let i = 0; i < (low ? 4 : 8); i++) {
    const g = new THREE.IcosahedronGeometry(0.18 + Math.random() * 0.25, 0);
    const m = new THREE.Mesh(g, iceMat);
    const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 6;
    m.position.set(Math.cos(a) * r, 0.02, Math.sin(a) * r - 1);
    m.scale.y = 0.5;
    m.userData.phase = Math.random() * 10;
    stage.add(m);
    chunks.push(m);
  }

  // ---------------------------------------------------------------- penguin
  const penguin = buildPenguin();
  penguin.root.position.y = 0.6;
  stage.add(penguin.root);

  // ---------------------------------------------------------------- snow
  const snowCount = reducedMotion ? 0 : low ? 350 : 800;
  const snowGeo = new THREE.BufferGeometry();
  const snowPos = new Float32Array(snowCount * 3);
  const snowVel = new Float32Array(snowCount);
  for (let i = 0; i < snowCount; i++) {
    snowPos.set([(Math.random() - 0.5) * 26, Math.random() * 12, (Math.random() - 0.5) * 18 - 2], i * 3);
    snowVel[i] = 0.25 + Math.random() * 0.5;
  }
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({
    size: 0.07, map: dotTexture(), transparent: true, depthWrite: false, opacity: 0.9, color: 0xffffff
  }));
  scene.add(snow);

  // ---------------------------------------------------------------- camera poses per page
  const POSES = {
    home: { cam: [0, 1.55, 5.8], look: [0, 0.95, 0], stageX: 0.64, aurora: 1 },
    tasks: { cam: [0, 2.6, 9.5], look: [0, 1.2, 0], stageX: 0.76, aurora: 0.8 },
    reminders: { cam: [-1, 2.2, 9], look: [0, 1.4, 0], stageX: 0.76, aurora: 1.1 },
    habits: { cam: [1, 2.4, 9.2], look: [0, 1.3, 0], stageX: 0.76, aurora: 0.9 },
    desktop: { cam: [1, 2.4, 9.2], look: [0, 1.3, 0], stageX: 0.76, aurora: 1.2 },
    login: { cam: [0, 1.5, 5.6], look: [0, 0.95, 0], stageX: 0.5, aurora: 1.4 },
    focus: { cam: [0, 1.35, 7.2], look: [0, 1.05, 0], stageX: -0.44, aurora: 1.7 }
  };
  let pose = POSES.home;
  const camTarget = new THREE.Vector3(...pose.cam);
  const lookTarget = new THREE.Vector3(...pose.look);
  const look = lookTarget.clone();
  let stageX = pose.stageX;

  // ---------------------------------------------------------------- input
  const mouse = new THREE.Vector2(0, 0);
  const smoothMouse = new THREE.Vector2(0, 0);
  addEventListener('pointermove', (e) => {
    mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  }, { passive: true });

  // ---------------------------------------------------------------- theme
  let night = theme === 'night' ? 1 : 0, nightTarget = night;
  let auroraTarget = 1;
  function applyThemeColors(n) {
    skyUniforms.uNight.value = n;
    starMat.opacity = 0.85 * n;
    fogColor.setRGB(0.024 + (0.8 - 0.024) * (1 - n), 0.07 + (0.9 - 0.07) * (1 - n), 0.15 + (0.98 - 0.15) * (1 - n));
    scene.fog.color.copy(fogColor);
    scene.fog.density = 0.035 - 0.017 * (1 - n);
    seaUniforms.uDeep.value.setRGB(0.016 + 0.1 * (1 - n), 0.1 + 0.25 * (1 - n), 0.18 + 0.3 * (1 - n));
    seaUniforms.uShallow.value.setRGB(0.05 + 0.2 * (1 - n), 0.29 + 0.3 * (1 - n), 0.43 + 0.3 * (1 - n));
    seaUniforms.uHorizon.value.setRGB(0.03 + 0.8 * (1 - n), 0.13 + 0.78 * (1 - n), 0.23 + 0.75 * (1 - n));
    hemi.intensity = 1.0 + 0.5 * (1 - n);
    sun.intensity = 1.4 + 0.8 * (1 - n);
  }
  applyThemeColors(night);

  // ---------------------------------------------------------------- resize / visibility
  function resize() {
    const w = innerWidth, hgt = innerHeight;
    renderer.setSize(w, hgt, false);
    camera.aspect = w / hgt;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  // ---------------------------------------------------------------- loop
  const clock = new THREE.Clock();
  let running = true, raf = 0, routeName = 'home';
  let lastDraw = 0, slowFrames = 0, sampled = 0;
  // Full frame rate only where the scene is the star; content pages get a calmer 30 fps.
  const frameGap = () => (low || (routeName !== 'home' && routeName !== 'focus') ? 1000 / 30 : 1000 / 60) - 2;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!running || document.hidden) return;
    if (now - lastDraw < frameGap()) return;
    const gap = now - lastDraw;
    lastDraw = now;
    // Adaptive quality: if frames keep coming in slow, render at a lower resolution.
    if (gap < 500) {
      sampled++;
      if (gap > frameGap() * 1.6 + 8) slowFrames++;
      if (sampled >= 90) {
        if (slowFrames > 30 && pixelRatio > 0.6) { pixelRatio = Math.max(0.6, pixelRatio - 0.25); renderer.setPixelRatio(pixelRatio); resize(); }
        sampled = 0; slowFrames = 0;
      }
    }
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    // Ease theme, aurora, camera and stage toward their targets.
    const k = 1 - Math.pow(0.0015, dt);
    night += (nightTarget - night) * k * 0.8;
    applyThemeColors(night);
    skyUniforms.uAurora.value += (auroraTarget - skyUniforms.uAurora.value) * k;
    skyUniforms.uTime.value = t;
    seaUniforms.uTime.value = t;

    smoothMouse.lerp(mouse, 1 - Math.pow(0.02, dt));
    const narrow = camera.aspect < 1.1;
    // stageX is a fraction of the visible half-width, so the penguin lands in the same screen spot at any window size.
    const dist = Math.hypot(camTarget.x - lookTarget.x, camTarget.y - lookTarget.y, camTarget.z - lookTarget.z);
    const halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist * camera.aspect;
    const sx = narrow ? 0 : stageX * halfW / 0.65;
    stage.position.x += (sx - stage.position.x) * k;
    camera.position.lerp(camTarget, k);
    camera.position.x += smoothMouse.x * 0.25 * k;
    camera.position.y += smoothMouse.y * 0.12 * k;
    look.lerp(lookTarget, k);
    camera.lookAt(look.x + stage.position.x * 0.35, look.y, look.z);
    seaUniforms.uCam.value.copy(camera.position);

    // Floating bits
    stage.position.y = Math.sin(t * 0.7) * 0.04;
    stage.rotation.z = Math.sin(t * 0.5) * 0.012;
    foam.material.opacity = 0.25 + Math.sin(t * 1.4) * 0.1;
    foam.scale.setScalar(1 + Math.sin(t * 1.4) * 0.03);
    for (const c of chunks) {
      c.position.y = Math.sin(t * 0.9 + c.userData.phase) * 0.06;
      c.rotation.y += dt * 0.05;
    }

    // Snow
    if (snowCount) {
      const p = snowGeo.attributes.position.array;
      for (let i = 0; i < snowCount; i++) {
        p[i * 3 + 1] -= snowVel[i] * dt;
        p[i * 3] += Math.sin(t * 0.6 + i) * 0.12 * dt;
        if (p[i * 3 + 1] < 0) p[i * 3 + 1] = 12;
      }
      snowGeo.attributes.position.needsUpdate = true;
    }

    penguin.update(dt, t, smoothMouse, stage.position.x);
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running) clock.getDelta();
  });

  // ---------------------------------------------------------------- picking
  const ray = new THREE.Raycaster();
  function hitPenguin(clientX, clientY) {
    const ndc = new THREE.Vector2((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObject(penguin.root, true).length > 0;
  }
  /** Screen position of the penguin's head, for placing HTML speech bubbles. */
  function headScreenPos() {
    const v = new THREE.Vector3(0, 1.5, 0);
    penguin.root.localToWorld(v);
    v.project(camera);
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, visible: v.z < 1 };
  }

  return {
    setRoute(name) {
      routeName = name;
      pose = POSES[name] || POSES.home;
      camTarget.set(...pose.cam);
      lookTarget.set(...pose.look);
      stageX = pose.stageX;
      auroraTarget = pose.aurora;
      penguin.setMood(name === 'focus' ? 'calm' : name === 'login' ? 'watch' : 'normal');
    },
    setTheme(t) { nightTarget = t === 'night' ? 1 : 0; },
    celebrate: () => penguin.play('celebrate'),
    wave: () => penguin.play('wave'),
    hop: () => penguin.play('hop'),
    nope: () => penguin.play('nope'),
    /** 'normal' | 'watch' (stays put) | 'shy' (covers eyes) | 'peek' (one eye) */
    setMood: (m) => penguin.setMood(m),
    hitPenguin,
    poke(x, y) {
      if (!hitPenguin(x, y)) return false;
      penguin.play(Math.random() < 0.5 ? 'spin' : 'hop');
      return true;
    },
    headScreenPos,
    dispose() {
      cancelAnimationFrame(raf);
      renderer.dispose();
    }
  };
}

// ============================================================================
// The penguin: a 3D take on the sticker (round grey body, white face mask,
// grey belly, rosy cheeks, tiny beak, head tuft, little flippers and feet).
// ============================================================================
function buildPenguin() {
  const gradient = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 255, 255, 255, 255]), 3, 1);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  const toon = (color, extra = {}) => new THREE.MeshToonMaterial({ color, gradientMap: gradient, ...extra });
  const outline = new THREE.MeshBasicMaterial({ color: 0x141418, side: THREE.BackSide });

  const root = new THREE.Group();      // positioned on the iceberg; turns to face things
  const hopper = new THREE.Group();    // jumps / spins
  const body = new THREE.Group();      // breathes / waddles
  root.add(hopper);
  hopper.add(body);

  // Body with painted regions (dark back, white face mask, grey belly) via vertex colours.
  const R = 0.62, S = new THREE.Vector3(1, 0.9, 0.92);
  const bodyGeo = new THREE.SphereGeometry(R, 96, 64);
  const colors = [];
  const dark = new THREE.Color(0x55555b), white = new THREE.Color(0xffffff), grey = new THREE.Color(0xb6b6bb);
  const n = new THREE.Vector3();
  for (let i = 0; i < bodyGeo.attributes.position.count; i++) {
    n.fromBufferAttribute(bodyGeo.attributes.position, i).normalize();
    let c = dark;
    if (n.y < -0.1) c = grey;
    else {
      // two white lobes around the eyes, joined below with a dark notch on top
      const lobe = (cx) => Math.hypot((n.x - cx) / 0.42, (n.y - 0.12) / 0.32);
      const inFace = n.z > 0.2 && (lobe(-0.33) < 1 || lobe(0.33) < 1 || (Math.abs(n.x) < 0.3 && n.y < 0.12));
      if (inFace) c = white;
    }
    colors.push(c.r, c.g, c.b);
  }
  bodyGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const bodyMesh = new THREE.Mesh(bodyGeo, toon(0xffffff, { vertexColors: true }));
  bodyMesh.scale.copy(S);
  bodyMesh.position.y = 0.62;
  const bodyLine = new THREE.Mesh(bodyGeo, outline);
  bodyLine.scale.copy(S).multiplyScalar(1.045);
  bodyLine.position.copy(bodyMesh.position);
  body.add(bodyMesh, bodyLine);

  // Point on the body surface in direction (x, y, z)
  const surf = (x, y, z, out = 1) => {
    const d = new THREE.Vector3(x, y, z).normalize();
    return new THREE.Vector3(d.x * R * S.x * out, 0.62 + d.y * R * S.y * out, d.z * R * S.z * out);
  };
  const face = new THREE.Group();
  body.add(face);
  const eyeGeo = new THREE.SphereGeometry(0.058, 20, 14);
  const eyeMat = toon(0x141416);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat), eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.copy(surf(-0.33, 0.13, 0.93, 0.985)); eyeR.position.copy(surf(0.33, 0.13, 0.93, 0.985));
  eyeL.scale.set(1, 1, 0.6); eyeR.scale.set(1, 1, 0.6);
  face.add(eyeL, eyeR);
  const shineGeo = new THREE.SphereGeometry(0.016, 8, 6);
  const shine = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const e of [eyeL, eyeR]) {
    const s = new THREE.Mesh(shineGeo, shine);
    s.position.set(0.018, 0.022, 0.05);
    e.add(s);
  }

  const cheekGeo = new THREE.SphereGeometry(0.075, 16, 10);
  const cheekMat = new THREE.MeshBasicMaterial({ color: 0xf6a5b0, transparent: true, opacity: 0.9 });
  for (const sx of [-1, 1]) {
    const c = new THREE.Mesh(cheekGeo, cheekMat);
    c.position.copy(surf(sx * 0.55, 0.0, 0.83, 0.99));
    c.scale.set(1.15, 0.65, 0.25);
    c.lookAt(c.position.clone().multiplyScalar(2));
    face.add(c);
  }

  const beak = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 12), toon(0xf2a66e));
  beak.position.copy(surf(0, 0.05, 1, 1.0));
  beak.scale.set(1.25, 0.72, 0.85);
  const beakLine = new THREE.Mesh(beak.geometry, outline);
  beakLine.scale.setScalar(1.12);
  beak.add(beakLine);
  face.add(beak);

  // Head tuft: two little leaves
  const tuftMat = toon(0x55555b);
  for (const [x, tilt] of [[-0.05, 0.35], [0.06, -0.25]]) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 10), tuftMat);
    leaf.scale.set(0.6, 1.5, 0.6);
    leaf.position.set(x, 0.62 + R * S.y + 0.05, 0.02);
    leaf.rotation.z = tilt;
    const line = new THREE.Mesh(leaf.geometry, outline);
    line.scale.setScalar(1.18);
    leaf.add(line);
    body.add(leaf);
  }

  // Flippers on pivots at the shoulders
  const flipGeo = new THREE.SphereGeometry(0.2, 20, 14);
  const flipMat = toon(0xb6b6bb);
  const flippers = [-1, 1].map((sx) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.54, 0.62, 0.04);
    const f = new THREE.Mesh(flipGeo, flipMat);
    f.scale.set(0.42, 1, 0.7);
    f.position.set(sx * 0.07, -0.17, 0);
    f.rotation.z = sx * 0.35;
    const line = new THREE.Mesh(flipGeo, outline);
    line.scale.setScalar(1.12);
    f.add(line);
    pivot.add(f);
    body.add(pivot);
    pivot.userData.side = sx;
    pivot.userData.base = pivot.position.clone();
    // Where the flipper sits when covering the eyes: in front of the face.
    pivot.userData.cover = new THREE.Vector3(sx * 0.27, 0.57, 0.58);
    return pivot;
  });

  // Feet (stay on the ground; they step while waddling)
  const footGeo = new THREE.SphereGeometry(0.13, 18, 12);
  const footMat = toon(0x2a2a2e);
  const feet = [-1, 1].map((sx) => {
    const f = new THREE.Mesh(footGeo, footMat);
    f.scale.set(1.15, 0.45, 1.55);
    f.position.set(sx * 0.24, 0.04, 0.22);
    const toes = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), toon(0xf2b48c));
    toes.scale.set(1.4, 0.5, 0.7);
    toes.position.set(0, 0.08, 0.06);
    f.add(toes);
    hopper.add(f);
    f.userData.base = f.position.clone();
    return f;
  });

  // ---------------------------------------------------------------- behaviour
  let action = null;        // { name, t, dur }
  let mood = 'normal';
  let blinkT = 2 + Math.random() * 3, blink = 0;
  let strollT = 6 + Math.random() * 6, stroll = null;
  let heading = 0;          // current facing (radians around Y)
  let cover = 0;            // 0 = flippers down, 1 = covering both eyes

  function play(name) {
    const dur = { celebrate: 1.6, wave: 2.0, hop: 0.7, spin: 0.9, nope: 0.8 }[name] || 1;
    action = { name, t: 0, dur };
  }

  function update(dt, t, mouse, stageX) {
    // blink
    blinkT -= dt;
    if (blinkT <= 0) { blink = 0.14; blinkT = 2.5 + Math.random() * 4; }
    if (blink > 0) blink -= dt;
    const closed = mood === 'calm' || mood === 'shy' ? 0.12 : blink > 0 ? 0.1 : 1;
    eyeL.scale.y += (closed - eyeL.scale.y) * Math.min(1, dt * 30);
    eyeR.scale.y = eyeL.scale.y;

    // breathing
    const breath = Math.sin(t * (mood === 'calm' ? 1.4 : 2.2));
    body.scale.set(1 + breath * 0.012, 1 + breath * 0.022, 1 + breath * 0.012);

    // occasional stroll around the iceberg top
    let walking = false;
    if (!action && mood === 'normal') {
      strollT -= dt;
      if (!stroll && strollT <= 0) {
        const a = Math.random() * Math.PI * 2, r = 0.35 + Math.random() * 0.45;
        stroll = { x: Math.cos(a) * r, z: Math.sin(a) * r * 0.6 + 0.1 };
      }
      if (stroll) {
        const dx = stroll.x - root.position.x, dz = stroll.z - root.position.z;
        const dist = Math.hypot(dx, dz);
        const want = Math.atan2(dx, dz);
        heading = turnToward(heading, want, dt * 5);
        if (Math.abs(angleDiff(heading, want)) < 0.3) {
          const sp = Math.min(dist, dt * 0.45);
          root.position.x += (dx / (dist || 1)) * sp;
          root.position.z += (dz / (dist || 1)) * sp;
          walking = true;
        }
        if (dist < 0.02) { stroll = null; strollT = 5 + Math.random() * 8; }
      }
    }

    // when not strolling, face the viewer and follow the cursor a little
    if (!walking) {
      const want = mouse.x * 0.55 - stageX * 0.06;
      heading = turnToward(heading, want, dt * 3);
    }
    root.rotation.y = heading;
    body.rotation.x = -mouse.y * 0.08 * (walking ? 0 : 1);

    // waddle + stepping feet
    const step = walking ? t * 10 : 0;
    body.rotation.z = walking ? Math.sin(step) * 0.09 : body.rotation.z * 0.9;
    feet.forEach((f, i) => {
      const ph = step + i * Math.PI;
      f.position.y = f.userData.base.y + (walking ? Math.max(0, Math.sin(ph)) * 0.06 : 0);
      f.position.z = f.userData.base.z + (walking ? Math.cos(ph) * 0.06 : 0);
    });

    // flipper rest pose + per-action animation
    let flapL = 0, flapR = 0;
    hopper.position.y = 0;
    hopper.rotation.y = 0;
    if (walking) { flapL = Math.sin(step) * 0.25; flapR = -Math.sin(step) * 0.25; }
    if (action) {
      action.t += dt;
      const p = action.t / action.dur;
      if (action.name === 'celebrate') {
        hopper.position.y = Math.max(0, Math.sin(p * Math.PI * 2)) * 0.45;
        hopper.rotation.y = easeInOut(clamp01(p * 1.3)) * Math.PI * 2;
        flapL = 0.6 + Math.sin(action.t * 28) * 0.5;
        flapR = -flapL;
      } else if (action.name === 'wave') {
        flapR = -2.3 + Math.sin(action.t * 14) * 0.35;
      } else if (action.name === 'hop') {
        hopper.position.y = Math.sin(clamp01(p) * Math.PI) * 0.3;
        flapL = 0.7; flapR = -0.7;
      } else if (action.name === 'nope') {
        hopper.rotation.y = Math.sin(action.t * 22) * 0.35 * (1 - clamp01(p));
      } else if (action.name === 'spin') {
        hopper.position.y = Math.sin(clamp01(p) * Math.PI) * 0.25;
        hopper.rotation.y = easeInOut(clamp01(p)) * Math.PI * 2;
      }
      if (action.t >= action.dur) action = null;
    }
    // Shy: both flippers come up over the eyes. Peek: the right one drops a little.
    const wantCover = mood === 'shy' ? 1 : mood === 'peek' ? 1 : 0;
    cover += (wantCover - cover) * Math.min(1, dt * 10);
    let tz0 = -flapL, tz1 = -flapR;
    const c = action && action.name !== 'nope' ? 0 : cover;
    if (c > 0.01) {
      // Point both flippers up and slightly inward, over the eyes; peeking lowers the right one.
      const up = Math.PI + 0.32;   // the flipper mesh has its own inward tilt; this stands it upright
      tz0 += (up - tz0) * c;
      if (mood !== 'peek') tz1 += (-up - tz1) * c;   // peek: right flipper stays down, one eye shows
    }
    flippers[0].rotation.z += (tz0 - flippers[0].rotation.z) * Math.min(1, dt * 18);
    flippers[1].rotation.z += (tz1 - flippers[1].rotation.z) * Math.min(1, dt * 18);
    flippers.forEach((f, i) => {
      const fc = i === 1 && mood === 'peek' ? 0 : c;
      f.position.lerpVectors(f.userData.base, f.userData.cover, fc);
      f.rotation.x = -0.3 * fc;
    });
  }

  return {
    root, update, play,
    setMood(m) { mood = m; if (m !== 'normal') { stroll = null; root.position.set(0, root.position.y, 0); } }
  };
}

// ============================================================================
// helpers
// ============================================================================
function jitter(geo, amount, keepFlat) {
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  const seen = new Map();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!seen.has(key)) {
      const flat = keepFlat(v);
      seen.set(key, [(Math.random() - 0.5) * amount, flat ? 0 : (Math.random() - 0.5) * amount, (Math.random() - 0.5) * amount]);
    }
    const [dx, dy, dz] = seen.get(key);
    p.setXYZ(i, v.x + dx, v.y + dy, v.z + dz);
  }
  geo.computeVertexNormals();
}

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.4, 'rgba(255,255,255,.6)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeInOut = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const turnToward = (a, b, step) => {
  const d = angleDiff(a, b);
  return a + Math.sign(d) * Math.min(Math.abs(d), step);
};
