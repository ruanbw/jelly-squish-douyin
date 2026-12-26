import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// Dreamy pastel macaron + glossy jelly world: a glossy ceramic serving tray on a round pastel
// table, floating candy at varied depths and a candy-wonderland backdrop (aspect-cover cropped).
// Everything is procedural except the three optional textures under /assets; each one falls back
// to a canvas-painted equivalent if it does not load.
// ---------- shared constants (must match main.js / physics.js) ----------
const HALF_X = 3;
const HALF_Z = 2;
const WALL_T = 0.26;
const WALL_H = 0.5;
const BASE_H = 0.16;
const TABLE_TOP = -0.16; // top of the table = bottom of the tray base = tilt pivot height
// The sprinkle mat reaches a little under the walls (the wall foot starts at 3.115 / 2.115 from
// the centre) so the glossy pink wall rises straight out of the sprinkle floor, no bare seam.
const FLOOR_HALF_X = HALF_X + 0.14;
const FLOOR_HALF_Z = HALF_Z + 0.14;
// Table ellipse radii; the tray sits in the middle and the backdrop shows past the far edge.
const TABLE_RX = 8.6;
const TABLE_RZ = 6.6;
const TAU = Math.PI * 2;
const ASSETS = {
    bg: 'assets/img/bg-dream.jpg',
    sprinkle: 'assets/img/tex-sprinkle.jpg',
    table: 'assets/img/tex-table.jpg',
};
const PASTELS = {
    pink: '#ff92bf',
    strawberry: '#ff7fb2',
    mint: '#7fe2c6',
    lemon: '#ffd166',
    lavender: '#b39dff',
};
// ---------- helpers ----------
function seeded(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function canvas(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    return c;
}
function configure(tex, { repeat = [1, 1], aniso = 4, wrap = true } = {}) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = aniso;
    tex.wrapS = tex.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
    tex.needsUpdate = true;
    return tex;
}
function disposeScene(root) {
    root.traverse((o) => {
        if (o.isMesh) {
            o.geometry.dispose();
            o.material.dispose();
        }
    });
}
const loader = new THREE.TextureLoader();
// Loads an image texture. A missing file (or a dev server answering with an HTML page) leaves the
// procedural fallback the caller already installed in place.
function loadImageTexture(url, onReady) {
    loader.load(url, (tex) => {
        const img = tex.image;
        if (!img || !img.width || !img.height) {
            tex.dispose();
            return;
        }
        onReady(tex);
    }, undefined, () => { });
}
// ---------- procedural fallbacks (used until / unless the real assets load) ----------
// Seamless pastel sprinkle pattern: warm cream ground with rods and nonpareils.
function sprinkleCanvas() {
    const S = 512;
    return canvas(S, S, (g) => {
        g.fillStyle = '#e6dbc8';
        g.fillRect(0, 0, S, S);
        const grad = g.createLinearGradient(0, 0, S, S);
        grad.addColorStop(0, 'rgba(255,255,255,0.35)');
        grad.addColorStop(0.5, 'rgba(255,238,246,0.2)');
        grad.addColorStop(1, 'rgba(232,242,255,0.28)');
        g.fillStyle = grad;
        g.fillRect(0, 0, S, S);
        const rnd = seeded(2024);
        const colors = ['#f4a3c4', '#f7c3d8', '#f2dc8e', '#fbe9b0', '#9ed8c6', '#9cc9f0', '#c9b6f0', '#f4b494', '#fffaf2'];
        const wrapped = (draw) => {
            for (let ox = -S; ox <= S; ox += S)
                for (let oy = -S; oy <= S; oy += S)
                    draw(ox, oy);
        };
        g.lineCap = 'round';
        for (let i = 0; i < 110; i++) {
            const x = rnd() * S, y = rnd() * S, ang = rnd() * Math.PI;
            const dx = Math.cos(ang) * (8 + rnd() * 8), dy = Math.sin(ang) * (8 + rnd() * 8);
            g.strokeStyle = colors[(rnd() * colors.length) | 0];
            g.lineWidth = 5 + rnd() * 3;
            wrapped((ox, oy) => {
                g.beginPath();
                g.moveTo(x + ox - dx, y + oy - dy);
                g.lineTo(x + ox + dx, y + oy + dy);
                g.stroke();
            });
        }
        for (let i = 0; i < 90; i++) {
            const x = rnd() * S, y = rnd() * S, r = 2.5 + rnd() * 2.5;
            g.fillStyle = colors[(rnd() * colors.length) | 0];
            wrapped((ox, oy) => {
                g.beginPath();
                g.arc(x + ox, y + oy, r, 0, TAU);
                g.fill();
            });
        }
    });
}
// Seamless pastel marble: cream ground with soft pink / white swirls.
function tableCanvas() {
    const S = 512;
    return canvas(S, S, (g) => {
        g.fillStyle = '#f6e3d9';
        g.fillRect(0, 0, S, S);
        const rnd = seeded(77);
        const tints = ['rgba(255,205,220,0.55)', 'rgba(255,255,255,0.6)', 'rgba(255,224,206,0.6)', 'rgba(236,206,240,0.4)'];
        for (let i = 0; i < 30; i++) {
            const x = rnd() * S, y = rnd() * S, r = 50 + rnd() * 100;
            const tint = tints[(rnd() * tints.length) | 0];
            for (let ox = -S; ox <= S; ox += S) {
                for (let oy = -S; oy <= S; oy += S) {
                    const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
                    grad.addColorStop(0, tint);
                    grad.addColorStop(1, 'rgba(255,255,255,0)');
                    g.fillStyle = grad;
                    g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
                }
            }
        }
    });
}
// 16:9 dreamy candy sky: pastel gradient, bokeh orbs, cotton clouds and sparkles.
function backdropCanvas() {
    const W = 1280, H = 720;
    return canvas(W, H, (g) => {
        const sky = g.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, '#bda6ff');
        sky.addColorStop(0.3, '#f7b7e2');
        sky.addColorStop(0.58, '#ffd9e8');
        sky.addColorStop(0.8, '#ffeede');
        sky.addColorStop(1, '#fff7e6');
        g.fillStyle = sky;
        g.fillRect(0, 0, W, H);
        const rnd = seeded(11);
        const orbs = ['255,255,255', '255,214,238', '206,236,255', '255,236,196'];
        for (let i = 0; i < 24; i++) {
            const x = rnd() * W, y = rnd() * H * 0.75, r = 30 + rnd() * 140;
            const tint = orbs[(rnd() * orbs.length) | 0];
            const grad = g.createRadialGradient(x, y, 0, x, y, r);
            grad.addColorStop(0, `rgba(${tint},${(0.14 + rnd() * 0.2).toFixed(2)})`);
            grad.addColorStop(1, `rgba(${tint},0)`);
            g.fillStyle = grad;
            g.fillRect(x - r, y - r, r * 2, r * 2);
        }
        // cotton clouds along the lower third
        for (let i = 0; i < 16; i++) {
            const cx = rnd() * W, cy = H * (0.66 + rnd() * 0.3), s = 60 + rnd() * 110;
            for (let k = 0; k < 5; k++) {
                const x = cx + (k - 2) * s * 0.45 + (rnd() - 0.5) * s * 0.3;
                const y = cy + rnd() * s * 0.18;
                const r = s * (0.5 + rnd() * 0.45);
                const grad = g.createRadialGradient(x, y, 0, x, y, r);
                grad.addColorStop(0, 'rgba(255,250,253,0.85)');
                grad.addColorStop(0.6, 'rgba(255,240,250,0.45)');
                grad.addColorStop(1, 'rgba(255,240,250,0)');
                g.fillStyle = grad;
                g.fillRect(x - r, y - r, r * 2, r * 2);
            }
        }
        // sparkles
        g.strokeStyle = 'rgba(255,255,255,0.75)';
        g.lineWidth = 2;
        for (let i = 0; i < 30; i++) {
            const x = rnd() * W, y = rnd() * H * 0.7, r = 4 + rnd() * 10;
            g.beginPath();
            g.moveTo(x - r, y);
            g.lineTo(x + r, y);
            g.moveTo(x, y - r);
            g.lineTo(x, y + r);
            g.stroke();
        }
    });
}
// Peppermint pinwheel for lollipop faces (planar disc UVs).
function swirlCanvas(a, b) {
    const S = 256;
    return canvas(S, S, (g) => {
        g.fillStyle = a;
        g.fillRect(0, 0, S, S);
        g.translate(S / 2, S / 2);
        const R = S / 2, arms = 6, twist = 1.05, sector = TAU / arms, steps = 20;
        for (let k = 0; k < arms; k += 2) {
            const a0 = k * sector;
            g.beginPath();
            for (let i = 0; i <= steps; i++) {
                const t = i / steps, ang = a0 + twist * t;
                const x = Math.cos(ang) * t * R, y = Math.sin(ang) * t * R;
                i ? g.lineTo(x, y) : g.moveTo(x, y);
            }
            for (let i = steps; i >= 0; i--) {
                const t = i / steps, ang = a0 + sector + twist * t;
                g.lineTo(Math.cos(ang) * t * R, Math.sin(ang) * t * R);
            }
            g.closePath();
            g.fillStyle = b;
            g.fill();
        }
    });
}
// ---------- custom pastel studio environment (PMREM source) ----------
// A gradient sky dome plus bright emissive panels; PMREM turns it into the colourful reflections
// that make the clearcoat / jelly surfaces read as glossy plastic instead of flat matte.
function studioScene() {
    const s = new THREE.Scene();
    // r160 has no scene.environmentIntensity, so the former 0.68 environment scale is baked into
    // the PMREM source directly (linear scale before prefiltering = same reflection intensity).
    const ENV_SCALE = 0.68;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 20), new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
            uTop: { value: new THREE.Color('#ffd9ef').multiplyScalar(0.3 * ENV_SCALE) },
            uHorizon: { value: new THREE.Color('#fff1e2').multiplyScalar(0.32 * ENV_SCALE) },
            uBottom: { value: new THREE.Color('#e4d4ff').multiplyScalar(0.09 * ENV_SCALE) },
        },
        vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
        }`,
        fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 uTop, uHorizon, uBottom;
        void main() {
          float h = normalize( vDir ).y;
          vec3 c = h > 0.0 ? mix( uHorizon, uTop, pow( h, 0.65 ) ) : mix( uHorizon, uBottom, pow( - h, 0.55 ) );
          gl_FragColor = vec4( c, 1.0 );
        }`,
    }));
    s.add(dome);
    const panel = (w, h, color, power, x, y, z) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power * ENV_SCALE), side: THREE.DoubleSide }));
        m.position.set(x, y, z);
        m.lookAt(0, 0, 0);
        s.add(m);
    };
    panel(14, 9, '#fff3e4', 1.6, 7, 15, 8); // warm key softbox overhead-front
    panel(9, 7, '#ff9ed2', 0.9, -14, 5, 3); // pastel pink
    panel(9, 7, '#8fe4ff', 0.8, 13, 4, -5); // pastel cyan
    panel(7, 6, '#a8f2d6', 0.6, -4, 4, -15); // pastel mint
    panel(7, 6, '#c9b2ff', 0.55, 4, 3, 15); // pastel lavender
    // bright little glints: show up as sparkles on glossy surfaces
    const glintGeo = new THREE.SphereGeometry(1.1, 16, 12);
    for (const [x, y, z] of [[-8, 9, 6], [9, 8, -7], [-10, 3, -8], [6, 4, 11]]) {
        const m = new THREE.Mesh(glintGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff').multiplyScalar(2.5 * ENV_SCALE) }));
        m.position.set(x, y, z);
        s.add(m);
    }
    // warm bounce floor: upward-facing faces pick up warm light from below
    const bounce = new THREE.Mesh(new THREE.CircleGeometry(34, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd2c0').multiplyScalar(0.2 * ENV_SCALE) }));
    bounce.rotation.x = -Math.PI / 2;
    bounce.position.y = -6;
    s.add(bounce);
    return s;
}
export function createDreamWorld({ scene, renderer }) {
    const aniso = Math.max(4, renderer.capabilities.getMaxAnisotropy());
    const rnd = seeded(0x5eed1);
    /* ---------- 1. environment reflections ---------- */
    const pmrem = new THREE.PMREMGenerator(renderer);
    const studio = studioScene();
    const envTarget = pmrem.fromScene(studio, 0.04);
    pmrem.dispose();
    disposeScene(studio);
    scene.environment = envTarget.texture;
    /* ---------- 2. dreamy backdrop: scene.background, cropped like CSS object-fit: cover ---------- */
    const viewSize = new THREE.Vector2();
    let bgAspect = 16 / 9;
    let bgTexture = configure(new THREE.CanvasTexture(backdropCanvas()), { wrap: false });
    scene.background = bgTexture;
    let lastAspect = -1;
    function fitBackground() {
        renderer.getSize(viewSize);
        const aspect = viewSize.x / Math.max(1, viewSize.y);
        if (aspect === lastAspect)
            return;
        lastAspect = aspect;
        // The background quad samples uv' = repeat * uv + offset (texture centre defaults to 0,0), so
        // shrinking the repeated span and centring it crops the image without stretching it.
        const sx = Math.min(1, aspect / bgAspect);
        const sy = Math.min(1, bgAspect / aspect);
        bgTexture.repeat.set(sx, sy);
        bgTexture.offset.set((1 - sx) * 0.5, (1 - sy) * 0.5);
    }
    loadImageTexture(ASSETS.bg, (tex) => {
        configure(tex, { wrap: false, aniso });
        bgAspect = tex.image.width / tex.image.height;
        const prev = bgTexture;
        bgTexture = tex;
        scene.background = tex;
        prev.dispose();
        lastAspect = -1;
    });
    /* ---------- 3. tray: strawberry-cream glossy ceramic, footprint == physics ---------- */
    const tray = new THREE.Group();
    tray.name = 'tray';
    scene.add(tray);
    const ceramic = new THREE.MeshPhysicalMaterial({
        color: '#ffa9c9',
        roughness: 0.22,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        ior: 1.5,
        sheen: 0.35,
        sheenColor: '#fff0f7',
        sheenRoughness: 0.5,
        envMapIntensity: 1.15,
    });
    const creamCeramic = new THREE.MeshPhysicalMaterial({
        color: '#ffe2c9',
        roughness: 0.3,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.07,
        envMapIntensity: 1.05,
    });
    // Rounding: radius 0.115 on a 0.26 thick wall rounds the top almost into a lip, and both walls
    // share the same corner fillet radius so the outer corners join cleanly.
    const wallLongGeo = new RoundedBoxGeometry(HALF_X * 2 + WALL_T * 2, WALL_H, WALL_T, 5, 0.115);
    const wallShortGeo = new RoundedBoxGeometry(WALL_T, WALL_H, HALF_Z * 2 + WALL_T * 2, 5, 0.115);
    const wallDefs = [
        [wallLongGeo, 0, -HALF_Z - WALL_T / 2],
        [wallLongGeo, 0, HALF_Z + WALL_T / 2],
        [wallShortGeo, -HALF_X - WALL_T / 2, 0],
        [wallShortGeo, HALF_X + WALL_T / 2, 0],
    ];
    const rims = wallDefs.map(([geo, x, z]) => {
        const m = new THREE.Mesh(geo, ceramic);
        m.position.set(x, WALL_H / 2, z); // y 0 .. 0.5, matching physics floorY + wallHeight
        m.castShadow = true;
        m.receiveShadow = true;
        m.userData.rim = true;
        m.name = 'rim';
        tray.add(m);
        return m;
    });
    const base = new THREE.Mesh(new RoundedBoxGeometry(HALF_X * 2 + WALL_T * 2, BASE_H, HALF_Z * 2 + WALL_T * 2, 5, 0.07), creamCeramic);
    base.position.y = -BASE_H / 2; // spans -0.16 .. 0, bottom rests on the table
    base.castShadow = true;
    base.receiveShadow = true;
    tray.add(base);
    // Sprinkle floor mat (seamless texture, repeat ~2 world units per tile).
    const fallbackSprinkle = configure(new THREE.CanvasTexture(sprinkleCanvas()), { repeat: [3, 2], aniso });
    const floorMat = new THREE.MeshPhysicalMaterial({
        map: fallbackSprinkle,
        roughness: 0.32,
        metalness: 0,
        clearcoat: 0.7,
        clearcoatRoughness: 0.12,
        envMapIntensity: 0.9,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR_HALF_X * 2, FLOOR_HALF_Z * 2), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.002; // 2 mm above the base top, just clear of z-fighting
    floor.receiveShadow = true;
    tray.add(floor);
    loadImageTexture(ASSETS.sprinkle, (tex) => {
        configure(tex, { repeat: [3, 2], aniso });
        floorMat.map = tex;
        floorMat.needsUpdate = true;
        fallbackSprinkle.dispose();
    });
    /* ---------- 4. round glossy pastel table under the tray ---------- */
    const fallbackTable = configure(new THREE.CanvasTexture(tableCanvas()), { repeat: [3, 2.5], aniso });
    const tableMat = new THREE.MeshPhysicalMaterial({
        map: fallbackTable,
        roughness: 0.26,
        metalness: 0,
        clearcoat: 0.6,
        clearcoatRoughness: 0.14,
        sheen: 0.25,
        sheenColor: '#fff0e6',
        sheenRoughness: 0.6,
        envMapIntensity: 0.9,
    });
    loadImageTexture(ASSETS.table, (tex) => {
        configure(tex, { repeat: [4, 3.2], aniso });
        tableMat.map = tex;
        tableMat.needsUpdate = true;
        fallbackTable.dispose();
    });
    const tableTop = new THREE.Mesh(new THREE.CircleGeometry(1, 96), tableMat);
    tableTop.rotation.x = -Math.PI / 2;
    tableTop.scale.set(TABLE_RX, TABLE_RZ, 1); // planar UVs stretch over the ellipse, repeat is isotropic
    tableTop.position.y = TABLE_TOP;
    tableTop.receiveShadow = true;
    scene.add(tableTop);
    const tableSide = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.42, 96, 1, true), new THREE.MeshPhysicalMaterial({
        color: '#ffe9dd',
        roughness: 0.3,
        metalness: 0,
        clearcoat: 0.8,
        clearcoatRoughness: 0.1,
        envMapIntensity: 0.9,
    }));
    tableSide.scale.set(TABLE_RX, 1, TABLE_RZ);
    tableSide.position.y = TABLE_TOP - 0.21;
    tableSide.receiveShadow = true;
    scene.add(tableSide);
    /* ---------- 5. lights + fog ---------- */
    const key = new THREE.DirectionalLight('#fff1e0', 1.15);
    key.position.set(4.2, 9.0, 6.2);
    key.target.position.set(0, 0.3, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const shadowCam = key.shadow.camera;
    shadowCam.left = -5.5;
    shadowCam.right = 5.5;
    shadowCam.top = 5.5;
    shadowCam.bottom = -5.5;
    shadowCam.near = 0.5;
    shadowCam.far = 32;
    shadowCam.updateProjectionMatrix();
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 4;
    scene.add(key, key.target);
    const rimPink = new THREE.DirectionalLight('#ffb0d8', 0.45);
    rimPink.position.set(-5.5, 4.5, -6);
    rimPink.target.position.set(0, 0.4, 0);
    const rimCyan = new THREE.DirectionalLight('#9fe4ff', 0.4);
    rimCyan.position.set(5.5, 3.5, -5.5);
    rimCyan.target.position.set(0, 0.4, 0);
    scene.add(rimPink, rimPink.target, rimCyan, rimCyan.target);
    const hemi = new THREE.HemisphereLight('#fff2fb', '#ffe4d0', 0.22);
    scene.add(hemi);
    // Subtle warm haze: only the far table rim and distant floaters fade, nothing near the tray.
    scene.fog = new THREE.Fog('#f6e2dd', 26, 85);
    /* ---------- 6. decor: floating macarons, lollipops, bubbles, pearls and cloud puffs ---------- */
    const decor = new THREE.Group();
    decor.name = 'decor';
    scene.add(decor);
    // each floater: { obj, base, phase, bob, sway, spin, rotY, tiltX, tiltZ, wobble, speed }
    const floaters = [];
    function addFloater(obj, x, y, z, opts = {}) {
        const { scale = 1, rotY = rnd() * TAU, tiltX = 0, tiltZ = 0, bob = 0.2, sway = 0.12, spin = 0.24, wobble = 0.1, speed = 0.55, } = opts;
        obj.position.set(x, y, z);
        obj.rotation.set(tiltX, rotY, tiltZ);
        if (scale !== 1)
            obj.scale.setScalar(scale);
        decor.add(obj);
        floaters.push({ obj, base: new THREE.Vector3(x, y, z), phase: rnd() * TAU, bob, sway, spin, rotY, tiltX, tiltZ, wobble, speed });
        return obj;
    }
    // --- macarons: two squashed glossy shells with a cream filling band, unit radius, height 1.2 ---
    const macaronShellGeo = new THREE.SphereGeometry(1, 28, 18);
    const macaronFillGeo = new THREE.CylinderGeometry(0.98, 0.98, 0.3, 36);
    const macaronFillMat = new THREE.MeshPhysicalMaterial({
        color: '#fff5ea', roughness: 0.42, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.16, envMapIntensity: 0.85,
    });
    const shellMats = new Map();
    const macaronShellMat = (color) => {
        let m = shellMats.get(color);
        if (!m) {
            m = new THREE.MeshPhysicalMaterial({
                color, roughness: 0.34, metalness: 0, clearcoat: 0.9, clearcoatRoughness: 0.09,
                sheen: 0.45, sheenColor: '#ffffff', sheenRoughness: 0.5, envMapIntensity: 1.05,
            });
            shellMats.set(color, m);
        }
        return m;
    };
    function makeMacaron(color) {
        const g = new THREE.Group();
        const shell = macaronShellMat(color);
        const top = new THREE.Mesh(macaronShellGeo, shell);
        top.scale.set(1, 0.42, 1);
        top.position.y = 0.18;
        const bottom = new THREE.Mesh(macaronShellGeo, shell);
        bottom.scale.set(1, 0.42, 1);
        bottom.position.y = -0.18;
        const filling = new THREE.Mesh(macaronFillGeo, macaronFillMat);
        g.add(top, bottom, filling);
        return g;
    }
    // --- lollipops: glossy swirl disc + rounded rim + cream stick, unit head radius, stick to y=-2.6 ---
    const lollipopDiscGeo = new THREE.CylinderGeometry(0.94, 0.94, 0.22, 40);
    const lollipopRimGeo = new THREE.TorusGeometry(0.95, 0.1, 12, 44);
    const lollipopStickGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.8, 12);
    const stickMat = new THREE.MeshPhysicalMaterial({
        color: '#fff7ee', roughness: 0.28, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.12, envMapIntensity: 0.9,
    });
    const swirlMats = new Map();
    function makeLollipop(base, swirl) {
        const g = new THREE.Group();
        const key = `${base}|${swirl}`;
        let discMat = swirlMats.get(key);
        if (!discMat) {
            discMat = new THREE.MeshPhysicalMaterial({
                map: configure(new THREE.CanvasTexture(swirlCanvas(base, swirl)), { wrap: false }),
                roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.3,
            });
            swirlMats.set(key, discMat);
        }
        const disc = new THREE.Mesh(lollipopDiscGeo, discMat);
        disc.rotation.x = Math.PI / 2; // flat faces look along +-z
        const rim = new THREE.Mesh(lollipopRimGeo, new THREE.MeshPhysicalMaterial({ color: base, roughness: 0.14, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.25 }));
        const stick = new THREE.Mesh(lollipopStickGeo, stickMat);
        stick.position.y = -1.7; // from -0.8 to -2.6, top tucked inside the disc
        g.add(disc, rim, stick);
        return g;
    }
    // --- bubbles, pearls, clouds ---
    const sphereGeo = new THREE.SphereGeometry(1, 24, 16);
    const bubbleMat = new THREE.MeshPhysicalMaterial({
        color: '#ffffff', roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03,
        transparent: true, opacity: 0.34, depthWrite: false,
        iridescence: 0.7, iridescenceIOR: 1.35, sheen: 1, sheenColor: '#ffe8f8', sheenRoughness: 0.25, envMapIntensity: 1.7,
    });
    const pearlMats = ['#fff4fb', '#ffe2f2', '#e2f6ff', '#fff4d2'].map((color) => new THREE.MeshPhysicalMaterial({
        color, roughness: 0.16, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05,
        sheen: 1, sheenColor: '#ffffff', sheenRoughness: 0.3, envMapIntensity: 1.35,
        emissive: color, emissiveIntensity: 0.22, // keeps pearls luminous on their shaded side
    }));
    const cloudMat = new THREE.MeshStandardMaterial({
        color: '#fff0f9', roughness: 1, metalness: 0, emissive: '#ffd8ec', emissiveIntensity: 0.16,
        transparent: true, opacity: 0.78, depthWrite: false,
    });
    const cloudSphereGeo = new THREE.SphereGeometry(1, 18, 12);
    function makeCloud() {
        const parts = [];
        const count = 6 + ((rnd() * 3) | 0);
        for (let i = 0; i < count; i++) {
            const t = i / (count - 1) - 0.5;
            const centre = 1 - Math.abs(t) * 2; // 1 in the middle, 0 at the ends
            const r = 0.5 + rnd() * 0.26 + centre * 0.34;
            const puff = cloudSphereGeo.clone();
            puff.scale(r, r * (0.58 + rnd() * 0.14), r * 0.85);
            puff.translate(t * 2.1 + (rnd() - 0.5) * 0.25, (rnd() - 0.5) * 0.16 + centre * 0.2 + (rnd() < 0.3 ? 0.28 : 0), (rnd() - 0.5) * 0.7);
            parts.push(puff);
        }
        const geo = mergeGeometries(parts);
        parts.forEach((g) => g.dispose());
        return new THREE.Mesh(geo, cloudMat);
    }
    // Floating macarons [x, y, z, radius, colour, spin]. The first four frame the default camera
    // view; the rest are further out for orbiting.
    const MACARONS = [
        [-4.2, 1.45, -1.2, 0.55, PASTELS.lavender, 0.3],
        [-4.0, 1.2, -3.5, 0.52, PASTELS.pink, -0.26],
        [2.3, 1.5, -3.7, 0.5, PASTELS.lemon, 0.28],
        [4.6, 1.4, -3.3, 0.6, PASTELS.mint, -0.3],
        [-6.5, 2.4, -1.4, 0.82, PASTELS.strawberry, 0.22],
        [6.9, 2.3, -1.6, 0.78, PASTELS.pink, -0.24],
        [-2.0, 2.6, -6.4, 0.85, PASTELS.mint, 0.2],
        [2.6, 2.8, -6.8, 0.9, PASTELS.lemon, -0.2],
        [0.4, 3.4, -9.6, 1.0, PASTELS.lavender, 0.16],
        [-8.4, 3.2, 0.6, 0.95, PASTELS.strawberry, 0.18],
        [8.6, 2.9, 0.8, 0.9, PASTELS.mint, -0.18],
    ];
    for (const [x, y, z, radius, color, spin] of MACARONS) {
        addFloater(makeMacaron(color), x, y, z, { scale: radius, bob: 0.2, sway: 0.12, spin, wobble: 0.14, speed: 0.55 });
    }
    // Floating lollipops [x, y, z, radius, swirl pair, tiltZ, spin]
    const LOLLIPOPS = [
        [-4.2, 2.5, -1.0, 0.55, ['#ffb3d1', '#fff6fb'], 0.22, 0.34],
        [4.0, 1.9, 0.2, 0.55, ['#a7e8d3', '#fffdf2'], -0.2, -0.3],
        [-7.2, 2.6, -3.4, 0.9, ['#c9b8ff', '#fff3fb'], 0.26, 0.24],
        [7.0, 2.9, -3.6, 0.85, ['#ffb3d1', '#fffdf2'], -0.24, -0.26],
        [0.0, 2.6, -8.0, 0.95, ['#ffe6a3', '#fffaf0'], -0.18, 0.2],
        [5.8, 2.0, 1.4, 0.7, ['#a7e8d3', '#fffdf2'], 0.2, 0.3],
        [-6.0, 2.2, 1.2, 0.75, ['#ffb3d1', '#fff6fb'], -0.22, -0.28],
    ];
    for (const [x, y, z, radius, [base, swirl], tiltZ, spin] of LOLLIPOPS) {
        addFloater(makeLollipop(base, swirl), x, y, z, { scale: radius, tiltZ, bob: 0.22, sway: 0.1, spin, wobble: 0.08, speed: 0.5 });
    }
    // Soft cloud puffs [x, y, z, scale] drifting behind and beside the round table.
    const CLOUDS = [
        [-5.6, 1.05, -4.6, 0.75],
        [5.7, 1.1, -4.7, 0.8],
        [-7.8, 0.9, -5.4, 1.35],
        [8.0, 1.0, -5.6, 1.35],
        [-9.2, 2.3, 1.8, 1.4],
        [9.4, 2.1, 2.0, 1.4],
        [-5.4, 2.9, -11.4, 1.6],
        [5.6, 3.1, -11.8, 1.65],
    ];
    for (const [x, y, z, scale] of CLOUDS) {
        addFloater(makeCloud(), x, y, z, {
            scale, rotY: (rnd() - 0.5) * 0.7, bob: 0.1, sway: 0.3, spin: 0, wobble: 0.025, speed: 0.22,
        });
    }
    // Bubbles + pearls scattered in a ring, varied depths and sizes.
    for (let i = 0; i < 30; i++) {
        const a = rnd() * TAU;
        const rad = 4.2 + rnd() * 6.5;
        const x = Math.cos(a) * rad;
        const z = Math.sin(a) * rad * 0.85;
        if (z > 2.6 && Math.abs(x) < 3.9)
            continue; // keep the default camera sightline clear
        if (Math.hypot(x, z) < 4.2)
            continue; // stay outside the tray
        const y = 0.55 + rnd() * 2.0 + rad * 0.07;
        if (rnd() < 0.42) {
            addFloater(new THREE.Mesh(sphereGeo, bubbleMat), x, y, z, {
                scale: 0.13 + rnd() * 0.2, bob: 0.25, sway: 0.25, spin: 0.12, wobble: 0.04, speed: 0.72,
            });
        }
        else {
            addFloater(new THREE.Mesh(sphereGeo, pearlMats[(rnd() * pearlMats.length) | 0]), x, y, z, {
                scale: 0.07 + rnd() * 0.12, bob: 0.18, sway: 0.2, spin: 0.2, wobble: 0.04, speed: 0.85,
            });
        }
    }
    // Macarons resting on the table (they cast shadows on the glossy surface).
    function restMacaron(x, z, radius, color, yaw, stackY = 0) {
        const m = makeMacaron(color);
        m.position.set(x, TABLE_TOP + stackY + 0.6 * radius, z);
        m.rotation.y = yaw;
        m.scale.setScalar(radius);
        m.traverse((o) => {
            if (o.isMesh) {
                o.castShadow = true;
                o.receiveShadow = true;
            }
        });
        decor.add(m);
        return m;
    }
    restMacaron(-3.85, 1.45, 0.48, PASTELS.mint, 0.5);
    restMacaron(4.0, 1.05, 0.44, PASTELS.pink, -0.4);
    restMacaron(4.3, -1.6, 0.42, PASTELS.lemon, 0.35);
    restMacaron(4.34, -1.54, 0.34, PASTELS.lavender, 1.05, 0.6 * 0.42); // stacked on the lemon one
    // Sprinkles and nonpareils scattered on the table around the tray (instanced, one draw call each).
    const sprinkleMat = new THREE.MeshPhysicalMaterial({
        color: '#ffffff', roughness: 0.3, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.14, envMapIntensity: 0.85,
    });
    const sprinkleColors = ['#ff9ec7', '#ffd27a', '#9ee3d0', '#9fd0ff', '#c4b0ff', '#ffb392', '#fff6ee'];
    const tablePoint = () => {
        // uniform-ish point in the table ellipse, kept clear of the tray footprint
        for (let tries = 0; tries < 40; tries++) {
            const a = rnd() * TAU, r = Math.sqrt(rnd());
            const x = Math.cos(a) * (TABLE_RX - 0.25) * r;
            const z = Math.sin(a) * (TABLE_RZ - 0.25) * r;
            if (Math.abs(x) < 3.75 && Math.abs(z) < 2.75)
                continue;
            return [x, z];
        }
        return [4.5, 0];
    };
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    const layFlat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    const yawQ = new THREE.Quaternion();
    function scatter(geo, count, y) {
        const mesh = new THREE.InstancedMesh(geo, sprinkleMat, count);
        for (let i = 0; i < count; i++) {
            const [x, z] = tablePoint();
            dummy.position.set(x, y, z);
            yawQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * TAU);
            dummy.quaternion.copy(yawQ).multiply(layFlat);
            dummy.scale.setScalar(1);
            dummy.updateMatrix();
            mesh.setMatrixAt(i, dummy.matrix);
            mesh.setColorAt(i, tint.set(sprinkleColors[(rnd() * sprinkleColors.length) | 0]));
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor)
            mesh.instanceColor.needsUpdate = true;
        mesh.receiveShadow = true;
        decor.add(mesh);
        return mesh;
    }
    scatter(new THREE.CapsuleGeometry(0.035, 0.13, 3, 6), 46, TABLE_TOP + 0.037);
    scatter(new THREE.SphereGeometry(0.04, 10, 8), 20, TABLE_TOP + 0.04);
    /* ---------- 7. animation + background fit ---------- */
    let clock = 0;
    function update(dt = 0, t, animate = true) {
        clock = t ?? clock + dt;
        for (const f of floaters) {
            if (animate) {
                const s = clock * f.speed + f.phase;
                f.obj.position.set(f.base.x + Math.sin(s * 0.62 + 1.3) * f.sway, f.base.y + Math.sin(s) * f.bob, f.base.z + Math.cos(s * 0.5 + 0.4) * f.sway);
                f.obj.rotation.set(f.tiltX + Math.sin(s * 0.8) * f.wobble, f.rotY + clock * f.spin, f.tiltZ + Math.cos(s * 0.7) * f.wobble);
            }
            else {
                f.obj.position.copy(f.base);
                f.obj.rotation.set(f.tiltX, f.rotY, f.tiltZ);
            }
        }
        fitBackground();
    }
    fitBackground();
    return { tray, rims, update, fitBackground, keyLight: key };
}
