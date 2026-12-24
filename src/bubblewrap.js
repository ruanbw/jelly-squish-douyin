import * as THREE from 'three';
import { bubblePop, bubbleRefill } from './audio.js';
// ---------------------------------------------------------------------------
// Bubble-wrap mode: a pastel glossy sheet of clear domes lying on the tray.
// Self-contained (own canvas textures + tiny sprite/ring pools); main.js only
// talks to it through the returned API, audio.js through bubblePop/bubbleRefill.
// ---------------------------------------------------------------------------
const COLS = 7;
const ROWS = 5;
const TOTAL = COLS * ROWS; // 35 domes, index = row * COLS + col
const SHEET_W = 5.8;
const SHEET_D = 3.8;
const SHEET_LIFT = 0.15; // group sits this far above the tray floor
const SHEET_TOP_LOCAL = 0; // local y of the backing's top face
const SPACING_X = 0.82;
const SPACING_Z = 0.74;
const BUBBLE_R = 0.27; // dome equator radius
const BUBBLE_H = 0.18; // dome height
const SKIRT_R = BUBBLE_R * 1.1; // flat molded lip around the dome
const BASE_Y = 0.002; // dome base, just above the backing
const PICK_Y = 0.085; // sphere centre used for ray picking
const PICK_TOL = BUBBLE_R * 1.15;
const INFLATE_DUR = 0.42; // per-bubble spring scale-in
const REFILL_STAGGER = 0.62; // diagonal wave spread over refill
const POP_DUR = 0.18; // collapse before hiding
const AUTO_REFILL_DELAY = 0.6; // pause after the last pop before refilling
const MAX_SPRITES = 96;
const TAU = Math.PI * 2;
const WHITE = new THREE.Color('#ffffff');
const TINTS = ['#8fe8d2', '#ffb49e', '#ff9ec6', '#bfaeff', '#ffe07a', '#9ed6ff', '#ffc8a6'];
// ---------- small helpers ----------
function easeOutBack(k, c = 1.9) {
    const x = k - 1;
    return 1 + (c + 1) * x * x * x + c * x * x;
}
function seeded(seed) {
    let s = seed >>> 0;
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
    };
}
function canvasTexture(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.lineJoin = g.lineCap = 'round';
    draw(g, w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
}
function roundedRectShape(w, d, r) {
    const x = -w / 2;
    const y = -d / 2;
    const s = new THREE.Shape();
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
    s.lineTo(x + w, y + d - r);
    s.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2, false);
    s.lineTo(x + r, y + d);
    s.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI, false);
    s.lineTo(x, y + r);
    s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
    return s;
}
function roundedRectPath(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
}
// Dome with a flat molded skirt: points run bottom -> top so LatheGeometry
// normals face outward/up.
function makeBubbleGeometry() {
    const pts = [
        new THREE.Vector2(SKIRT_R, 0),
        new THREE.Vector2(SKIRT_R * 0.965, 0.016),
        new THREE.Vector2(BUBBLE_R * 1.005, 0.014),
    ];
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 0.5;
        pts.push(new THREE.Vector2(Math.max(0.0005, BUBBLE_R * Math.cos(a)), 0.014 + BUBBLE_H * Math.sin(a)));
    }
    return new THREE.LatheGeometry(pts, 28);
}
// Pastel macaron backing: mint -> cream -> peach gradient, confetti, molded
// seats under each dome, glossy sheen band and a stitched inset border.
// Canvas x maps world x, canvas y maps world z (camera side is the bottom).
function drawBacking(g, w, h, bubbles) {
    const sx = w / SHEET_W;
    const sz = h / SHEET_D;
    const X = (x) => (x + SHEET_W / 2) * sx;
    const Z = (z) => (z + SHEET_D / 2) * sz;
    let grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#c3eee0');
    grad.addColorStop(0.45, '#e6f6e9');
    grad.addColorStop(0.72, '#ffe6d4');
    grad.addColorStop(1, '#ffd2dd');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    const glow = (cx, cy, r, rgb, a) => {
        const rg = g.createRadialGradient(cx, cy, 0, cx, cy, r);
        rg.addColorStop(0, `rgba(${rgb},${a})`);
        rg.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = rg;
        g.fillRect(cx - r, cy - r, r * 2, r * 2);
    };
    glow(w * 0.28, h * 0.24, w * 0.45, '255,255,255', 0.5);
    glow(w * 0.82, h * 0.85, w * 0.4, '255,236,214', 0.35);
    const rnd = seeded(20240613);
    for (let i = 0; i < 70; i++) {
        g.fillStyle = `rgba(255,255,255,${0.1 + rnd() * 0.2})`;
        g.beginPath();
        g.arc(rnd() * w, rnd() * h, 2 + rnd() * 5, 0, TAU);
        g.fill();
    }
    for (let i = 0; i < 22; i++) {
        const x = rnd() * w;
        const y = rnd() * h;
        const r = 5 + rnd() * 7;
        g.save();
        g.translate(x, y);
        g.rotate(rnd() * TAU);
        g.beginPath();
        for (let k = 0; k < 8; k++) {
            const rr = k % 2 ? r * 0.3 : r;
            const a = (k * Math.PI) / 4;
            g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        g.closePath();
        g.fillStyle = `rgba(255,255,255,${0.18 + rnd() * 0.2})`;
        g.fill();
        g.restore();
    }
    // Molded seats: frosted disc, bright lip ring, soft crescent shadow toward camera.
    for (const b of bubbles) {
        const px = X(b.x);
        const py = Z(b.z);
        const rr = BUBBLE_R * 1.18 * sx;
        const rg = g.createRadialGradient(px, py, rr * 0.25, px, py, rr);
        rg.addColorStop(0, 'rgba(255,255,255,0.42)');
        rg.addColorStop(0.78, 'rgba(255,255,255,0.2)');
        rg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = rg;
        g.beginPath();
        g.arc(px, py, rr, 0, TAU);
        g.fill();
        g.beginPath();
        g.arc(px, py, rr * 0.94, 0, TAU);
        g.strokeStyle = 'rgba(255,255,255,0.55)';
        g.lineWidth = Math.max(2, rr * 0.09);
        g.stroke();
        g.beginPath();
        g.arc(px, py, rr * 0.94, Math.PI * 0.12, Math.PI * 0.88);
        g.strokeStyle = 'rgba(96,140,128,0.34)';
        g.lineWidth = Math.max(2, rr * 0.09);
        g.stroke();
    }
    // Diagonal plastic sheen band.
    grad = g.createLinearGradient(0, h * 0.1, w, h * 0.5);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.14)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.14)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    // Stitched inset border for the edge highlight.
    const pad = 0.13 * sx;
    roundedRectPath(g, pad, pad, w - pad * 2, h - pad * 2, 0.26 * sx);
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 5;
    g.stroke();
    roundedRectPath(g, pad * 1.9, pad * 1.9, w - pad * 3.8, h - pad * 3.8, 0.21 * sx);
    g.strokeStyle = 'rgba(255,255,255,0.28)';
    g.lineWidth = 2.5;
    g.setLineDash([10, 12]);
    g.stroke();
    g.setLineDash([]);
}
const RING_GEO = new THREE.PlaneGeometry(1, 1);
// ---------------------------------------------------------------------------
export function createBubbleWrap({ scene }) {
    // ----- bubble layout -----
    const bubbles = [];
    for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < COLS; col++) {
            bubbles.push({
                col,
                row,
                index: row * COLS + col,
                x: (col - (COLS - 1) / 2) * SPACING_X,
                z: (row - (ROWS - 1) / 2) * SPACING_Z,
                tintIndex: (col * 2 + row) % TINTS.length,
                neighbors: [],
                mesh: null,
                state: 'empty', // 'inflating' | 'idle' | 'popped' | 'empty'
                phase: Math.random() * TAU,
                delay: 0,
                inflateT: 0,
                s: 0, // inflate scale
                sy: 1, // vertical squash
                sxz: 1, // lateral squash
                curSy: 1,
                curSxz: 1,
                popT: 0,
                popSy: 1,
                popSxz: 1,
                jigAmp: 0,
                jigT: 0,
                hovered: false,
            });
        }
    }
    for (const b of bubbles) {
        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                if (!dr && !dc)
                    continue;
                const r = b.row + dr;
                const c = b.col + dc;
                if (r >= 0 && r < ROWS && c >= 0 && c < COLS)
                    b.neighbors.push(bubbles[r * COLS + c]);
            }
        }
    }
    // ----- pastel backing sheet -----
    const backingTex = canvasTexture(1024, 672, (g, w, h) => drawBacking(g, w, h, bubbles));
    backingTex.wrapS = backingTex.wrapT = THREE.ClampToEdgeWrapping;
    // ExtrudeGeometry top UVs are raw shape coords (x, shapeY), so remap to 0..1.
    backingTex.repeat.set(1 / SHEET_W, 1 / SHEET_D);
    backingTex.offset.set(0.5, 0.5);
    const backingMat = new THREE.MeshPhysicalMaterial({
        map: backingTex,
        roughness: 0.34,
        metalness: 0,
        clearcoat: 0.5,
        clearcoatRoughness: 0.22,
        sheen: 0.35,
        sheenRoughness: 0.8,
        sheenColor: new THREE.Color('#ffffff'),
        envMapIntensity: 1.1,
    });
    const edgeMat = new THREE.MeshPhysicalMaterial({
        color: '#f6fffb',
        roughness: 0.28,
        metalness: 0,
        clearcoat: 0.7,
        clearcoatRoughness: 0.15,
        envMapIntensity: 1.2,
    });
    const backingGeo = new THREE.ExtrudeGeometry(roundedRectShape(SHEET_W, SHEET_D, 0.34), {
        depth: 0.055,
        bevelEnabled: true,
        bevelThickness: 0.022,
        bevelSize: 0.03,
        bevelSegments: 3,
        curveSegments: 14,
    });
    backingGeo.rotateX(-Math.PI / 2); // extrude goes up; shape y -> -z
    const backing = new THREE.Mesh(backingGeo, [backingMat, edgeMat]);
    backing.position.y = SHEET_TOP_LOCAL - 0.077; // top face lands at local y = 0
    backing.castShadow = false;
    backing.receiveShadow = false;
    // ----- clear glossy domes (shared geometry, one material per pastel tint) -----
    const bubbleGeo = makeBubbleGeometry();
    // Fake-glass shading injected into the standard physical shader: fresnel rim + hard glossy glint.
    // Keeps every dome reading as a clear inflated bubble even where the bright pastel env is flat.
    const glassify = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec3 bwV = normalize( vViewPosition );
  vec3 bwN = normalize( normal );
  float bwFres = pow( 1.0 - clamp( dot( bwN, bwV ), 0.0, 1.0 ), 2.4 );
  vec3 bwL = normalize( vec3( -0.42, 0.72, 0.62 ) );
  vec3 bwH = normalize( bwL + bwV );
  float bwGlint = pow( max( dot( bwN, bwH ), 0.0 ), 110.0 );
  float bwSoft = pow( max( dot( bwN, bwH ), 0.0 ), 16.0 );
  totalEmissiveRadiance += ( diffuseColor.rgb * 0.5 + vec3( 0.5 ) ) * bwFres * 1.25;
  totalEmissiveRadiance += vec3( 1.0, 0.99, 0.98 ) * ( bwGlint * 2.2 + bwSoft * 0.16 );
}`);
    };
    const tintMats = TINTS.map((hex) => {
        const m = new THREE.MeshPhysicalMaterial({
            color: hex,
            transparent: true,
            opacity: 0.7,
            roughness: 0.03,
            metalness: 0,
            clearcoat: 1,
            clearcoatRoughness: 0.02,
            iridescence: 0.8,
            iridescenceIOR: 1.3,
            iridescenceThicknessRange: [120, 420],
            envMapIntensity: 2.4,
            side: THREE.FrontSide,
            depthWrite: false,
        });
        m.onBeforeCompile = glassify;
        m.customProgramCacheKey = () => 'bubbleGlass';
        return m;
    });
    const tintColors = TINTS.map((hex) => new THREE.Color(hex));
    const group = new THREE.Group();
    group.name = 'bubblewrap';
    group.position.set(0, SHEET_LIFT, 0);
    group.visible = false;
    group.add(backing);
    for (const b of bubbles) {
        const mesh = new THREE.Mesh(bubbleGeo, tintMats[b.tintIndex]);
        mesh.position.set(b.x, BASE_Y, b.z);
        mesh.visible = false;
        mesh.renderOrder = 1;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        group.add(mesh);
        b.mesh = mesh;
        b.color = tintColors[b.tintIndex];
    }
    scene.add(group);
    // ----- fx textures + pools (sprites parented to group => local coords) -----
    const TEX = {
        droplet: canvasTexture(64, 64, (g) => {
            const grad = g.createRadialGradient(25, 23, 1, 32, 32, 30);
            grad.addColorStop(0, 'rgba(255,255,255,1)');
            grad.addColorStop(0.4, 'rgba(255,255,255,0.92)');
            grad.addColorStop(0.78, 'rgba(255,255,255,0.45)');
            grad.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = grad;
            g.beginPath();
            g.arc(32, 32, 30, 0, TAU);
            g.fill();
        }),
        sparkle: canvasTexture(64, 64, (g) => {
            g.translate(32, 32);
            g.beginPath();
            for (let i = 0; i < 8; i++) {
                const r = i % 2 ? 9 : 28;
                const a = -Math.PI / 2 + (i * Math.PI) / 4;
                g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
            }
            g.closePath();
            g.fillStyle = '#ffffff';
            g.fill();
        }),
        ring: canvasTexture(256, 256, (g) => {
            const grad = g.createRadialGradient(128, 128, 78, 128, 128, 128);
            grad.addColorStop(0, 'rgba(255,255,255,0)');
            grad.addColorStop(0.52, 'rgba(255,255,255,0)');
            grad.addColorStop(0.72, 'rgba(255,255,255,0.95)');
            grad.addColorStop(0.86, 'rgba(255,255,255,0.55)');
            grad.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = grad;
            g.beginPath();
            g.arc(128, 128, 128, 0, TAU);
            g.fill();
        }),
    };
    const liveSprites = [];
    const spritePools = { droplet: [], sparkle: [] };
    const liveRings = [];
    const ringPool = [];
    const _tmpColor = new THREE.Color();
    function emitSprite(kind, x, y, z, vx, vy, vz, opts) {
        if (liveSprites.length >= MAX_SPRITES)
            return;
        let s = spritePools[kind].pop();
        if (!s) {
            s = new THREE.Sprite(new THREE.SpriteMaterial({
                map: TEX[kind],
                transparent: true,
                depthWrite: false,
                toneMapped: false,
                blending: kind === 'sparkle' ? THREE.AdditiveBlending : THREE.NormalBlending,
            }));
            s.renderOrder = 20;
        }
        s.material.color.copy(opts.color);
        s.material.opacity = 1;
        s.material.rotation = Math.random() * TAU;
        s.position.set(x, y, z);
        s.scale.setScalar(0.001);
        s.userData = {
            kind,
            vx,
            vy,
            vz,
            size: opts.size,
            life: opts.life,
            age: 0,
            gravity: opts.gravity,
            spin: opts.spin,
        };
        group.add(s);
        liveSprites.push(s);
    }
    function emitRing(b) {
        let mesh = ringPool.pop();
        if (!mesh) {
            mesh = new THREE.Mesh(RING_GEO, new THREE.MeshBasicMaterial({
                map: TEX.ring,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                toneMapped: false,
                side: THREE.DoubleSide,
            }));
            mesh.rotation.x = -Math.PI / 2;
            mesh.renderOrder = 15;
        }
        mesh.position.set(b.x, 0.014, b.z);
        mesh.scale.set(0.12, 0.12, 1);
        mesh.material.color.copy(_tmpColor);
        mesh.material.opacity = 0.85;
        mesh.visible = true;
        group.add(mesh);
        liveRings.push({ mesh, age: 0, life: 0.38, from: 0.36, to: 1.35 });
    }
    function emitPopFx(b) {
        _tmpColor.copy(b.color).lerp(WHITE, 0.35);
        for (let i = 0; i < 6; i++) {
            const a = Math.random() * TAU;
            const sp = 0.9 + Math.random() * 1.4;
            emitSprite('droplet', b.x, 0.15, b.z, Math.cos(a) * sp, 1.5 + Math.random() * 1.7, Math.sin(a) * sp * 0.85, {
                size: 0.075 + Math.random() * 0.07,
                life: 0.42 + Math.random() * 0.26,
                gravity: -7.5,
                spin: (Math.random() - 0.5) * 3,
                color: _tmpColor,
            });
        }
        for (let i = 0; i < 3; i++) {
            const a = Math.random() * TAU;
            const sp = 0.9 + Math.random() * 1.6;
            emitSprite('sparkle', b.x, 0.17, b.z, Math.cos(a) * sp, 1.3 + Math.random() * 1.5, Math.sin(a) * sp * 0.85, {
                size: 0.13 + Math.random() * 0.1,
                life: 0.36 + Math.random() * 0.22,
                gravity: -1.6,
                spin: (Math.random() - 0.5) * 9,
                color: WHITE,
            });
        }
        emitRing(b);
    }
    function clearFx() {
        for (const s of liveSprites) {
            group.remove(s);
            spritePools[s.userData.kind].push(s);
        }
        liveSprites.length = 0;
        for (const r of liveRings) {
            group.remove(r.mesh);
            ringPool.push(r.mesh);
        }
        liveRings.length = 0;
    }
    function updateFx(dt) {
        for (let i = liveSprites.length - 1; i >= 0; i--) {
            const s = liveSprites[i];
            const d = s.userData;
            d.age += dt;
            const k = d.age / d.life;
            if (k >= 1) {
                group.remove(s);
                liveSprites.splice(i, 1);
                spritePools[d.kind].push(s);
                continue;
            }
            d.vy += d.gravity * dt;
            s.position.x += d.vx * dt;
            s.position.y += d.vy * dt;
            s.position.z += d.vz * dt;
            s.material.rotation += d.spin * dt;
            const grow = k < 0.16 ? THREE.MathUtils.smootherstep(k / 0.16, 0, 1) : 1;
            s.scale.setScalar(d.size * grow * (1 - 0.25 * k));
            s.material.opacity = k > 0.55 ? 1 - (k - 0.55) / 0.45 : 1;
        }
        for (let i = liveRings.length - 1; i >= 0; i--) {
            const r = liveRings[i];
            r.age += dt;
            const k = r.age / r.life;
            if (k >= 1) {
                group.remove(r.mesh);
                liveRings.splice(i, 1);
                ringPool.push(r.mesh);
                continue;
            }
            const e = 1 - Math.pow(1 - k, 2.4);
            const d = r.from + (r.to - r.from) * e;
            r.mesh.scale.set(d, d, 1);
            r.mesh.material.opacity = 0.85 * (1 - k);
        }
    }
    // ----- state -----
    let active = false;
    let started = false; // the sheet has been inflated at least once
    let popped = 0;
    let completed = false;
    let refillTimer = -1;
    let hoverB = null;
    // The sheet group never moves (fixed position/rotation/scale), so the world→local transform
    // is a constant translation; cache it instead of rebuilding the matrix on every pick.
    const invMat = new THREE.Matrix4().makeTranslation(0, -SHEET_LIFT, 0);
    const localRay = new THREE.Ray();
    const pickPoint = new THREE.Vector3();
    // Nearest bubble to the ray (in group-local space); popped/inflating bubbles
    // still claim their own footprint so pressing an already-popped spot cannot
    // accidentally pop the neighbour, but only idle bubbles are returned.
    function pick(raycaster) {
        if (!raycaster?.ray)
            return null;
        localRay.copy(raycaster.ray).applyMatrix4(invMat);
        localRay.direction.normalize();
        let best = null;
        let bestD = PICK_TOL * PICK_TOL;
        for (const b of bubbles) {
            pickPoint.set(b.x, PICK_Y, b.z);
            const d = localRay.distanceSqToPoint(pickPoint);
            if (d < bestD) {
                bestD = d;
                best = b;
            }
        }
        return best && best.state === 'idle' ? best : null;
    }
    function reset() {
        started = true;
        popped = 0;
        completed = false;
        refillTimer = -1;
        hoverB = null;
        clearFx();
        const span = COLS + ROWS - 2;
        for (const b of bubbles) {
            b.state = 'inflating';
            b.inflateT = 0;
            b.delay = ((b.col + b.row) / span) * REFILL_STAGGER;
            b.s = 0;
            b.sy = 1;
            b.sxz = 1;
            b.curSy = 1;
            b.curSxz = 1;
            b.popSy = 1;
            b.popSxz = 1;
            b.popT = 0;
            b.jigAmp = 0;
            b.jigT = 0;
            b.hovered = false;
            b.mesh.visible = false;
            b.mesh.scale.set(0, 0, 0);
        }
        bubbleRefill();
    }
    function pop(b) {
        if (b.state !== 'idle')
            return false;
        b.state = 'popped';
        b.popT = 0;
        b.popSy = b.curSy;
        b.popSxz = b.curSxz;
        b.hovered = false;
        if (hoverB === b)
            hoverB = null;
        popped++;
        for (const n of b.neighbors) {
            if (n.state !== 'idle')
                continue;
            const ortho = n.col === b.col || n.row === b.row;
            n.jigAmp = Math.min(0.3, n.jigAmp + (ortho ? 0.15 : 0.1));
            n.jigT = 0;
        }
        emitPopFx(b);
        bubblePop(b.index);
        if (typeof navigator !== 'undefined')
            navigator.vibrate?.(8);
        api.onPop?.(b.index);
        if (popped === TOTAL && !completed) {
            completed = true;
            refillTimer = AUTO_REFILL_DELAY;
            api.onComplete?.();
        }
        return true;
    }
    function update(dt, t, reducedMotion = false) {
        if (!active)
            return;
        dt = Math.min(Math.max(dt || 0, 0), 0.05);
        if (dt <= 0)
            return;
        const time = t ?? 0;
        if (refillTimer > 0) {
            refillTimer -= dt;
            if (refillTimer <= 0)
                reset();
        }
        for (const b of bubbles) {
            const mesh = b.mesh;
            switch (b.state) {
                case 'inflating': {
                    if (b.delay > 0) {
                        b.delay -= dt;
                        if (b.delay > 0)
                            break;
                        b.inflateT = -b.delay; // leftover time after the delay ran out
                    }
                    else {
                        b.inflateT += dt;
                    }
                    const k = Math.min(1, b.inflateT / INFLATE_DUR);
                    const s = easeOutBack(k);
                    b.s = s;
                    mesh.visible = b.inflateT > 0;
                    mesh.position.set(b.x, BASE_Y, b.z);
                    mesh.scale.set(s, s, s);
                    if (k >= 1) {
                        b.state = 'idle';
                        b.s = 1;
                        b.sy = 1;
                        b.sxz = 1;
                        b.curSy = 1;
                        b.curSxz = 1;
                        mesh.scale.set(1, 1, 1);
                    }
                    break;
                }
                case 'idle': {
                    b.jigT += dt;
                    let jig = 0;
                    if (b.jigAmp > 0.001) {
                        jig = b.jigAmp * Math.exp(-7 * b.jigT) * Math.cos(24 * b.jigT);
                        if (b.jigT > 1.1)
                            b.jigAmp = 0;
                    }
                    const breathe = reducedMotion ? 0 : Math.sin(time * 1.9 + b.phase) * 0.014;
                    const targetSy = (b.hovered ? 0.9 : 1) + breathe;
                    const targetSxz = (b.hovered ? 1.05 : 1) - breathe * 0.5;
                    const k = 1 - Math.exp(-dt * (b.hovered ? 18 : 9));
                    b.sy += (targetSy - b.sy) * k;
                    b.sxz += (targetSxz - b.sxz) * k;
                    const sy = b.sy + jig;
                    const sxz = b.sxz * (1 - 0.35 * jig);
                    b.curSy = sy;
                    b.curSxz = sxz;
                    mesh.position.set(b.x, BASE_Y, b.z);
                    mesh.scale.set(sxz, Math.max(0.02, sy), sxz);
                    break;
                }
                case 'popped': {
                    b.popT += dt;
                    const k = Math.min(1, b.popT / POP_DUR);
                    const e = 1 - Math.pow(1 - k, 2.2);
                    const sy = b.popSy + (0.04 - b.popSy) * e;
                    const sxz = b.popSxz + (1.24 - b.popSxz) * e;
                    mesh.position.set(b.x, BASE_Y, b.z);
                    mesh.scale.set(sxz, sy, sxz);
                    if (k >= 1) {
                        b.state = 'empty';
                        mesh.visible = false;
                    }
                    break;
                }
                default:
                    break; // 'empty'
            }
        }
        updateFx(dt);
    }
    const api = {
        group,
        setActive(on) {
            on = !!on;
            if (on) {
                active = true;
                group.visible = true;
                // Keep the current sheet (progress, popped bubbles, refill timer) across mode switches;
                // only inflate a fresh sheet the first time the mode is opened.
                if (!started)
                    reset();
            }
            else {
                active = false;
                group.visible = false;
                hoverB = null;
                clearFx();
            }
        },
        pointerDown(raycaster) {
            if (!active)
                return false;
            const hit = pick(raycaster);
            if (!hit)
                return false;
            return pop(hit);
        },
        pointerMove(raycaster, isDown) {
            if (!active)
                return false;
            const hit = pick(raycaster);
            if (hit !== hoverB) {
                if (hoverB)
                    hoverB.hovered = false;
                hoverB = hit;
                if (hoverB)
                    hoverB.hovered = true;
            }
            return !!(isDown && hit && pop(hit));
        },
        pointerUp() {
            // No held state: drag popping is driven by the isDown flag on pointerMove.
        },
        update,
        reset,
        // Temporarily reveal the hidden sheet (including un-inflated domes) so the renderer can
        // precompile its materials without waiting for the first switch into bubble mode.
        prewarm(fn) {
            const prevGroup = group.visible;
            const prev = bubbles.map((b) => b.mesh.visible);
            group.visible = true;
            for (const b of bubbles)
                b.mesh.visible = true;
            try {
                fn();
            }
            finally {
                for (let i = 0; i < bubbles.length; i++)
                    bubbles[i].mesh.visible = prev[i];
                group.visible = prevGroup;
            }
        },
        get progress() {
            return { popped, total: TOTAL };
        },
        onPop: null,
        onComplete: null,
    };
    return api;
}
