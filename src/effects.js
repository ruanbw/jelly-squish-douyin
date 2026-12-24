import * as THREE from 'three';
// 贴纸都是 canvas 画的：小爱心、星星、闪光、水珠、光环、泡泡和睡觉的 Z
function sticker(draw) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.translate(64, 64);
    g.lineJoin = g.lineCap = 'round';
    draw(g);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}
const outline = (g, fill) => {
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.stroke();
};
const WHITE = new THREE.Color('#ffffff');
const TEX = {
    heart: sticker((g) => {
        g.beginPath();
        g.moveTo(0, 40);
        g.bezierCurveTo(-70, -5, -35, -60, 0, -25);
        g.bezierCurveTo(35, -60, 70, -5, 0, 40);
        outline(g, '#ff5c8a');
    }),
    star: sticker((g) => {
        g.beginPath();
        for (let i = 0; i < 10; i++) {
            const r = i % 2 ? 22 : 50, a = -Math.PI / 2 + (i * Math.PI) / 5;
            g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        g.closePath();
        outline(g, '#ffd23f');
    }),
    sparkle: sticker((g) => {
        g.beginPath();
        for (let i = 0; i < 8; i++) {
            const r = i % 2 ? 9 : 52, a = (i * Math.PI) / 4;
            g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        g.closePath();
        g.fillStyle = '#ffffff';
        g.fill();
    }),
    // 更大的四角亮星，配加色混合当高光
    star2: sticker((g) => {
        g.beginPath();
        for (let i = 0; i < 8; i++) {
            const r = i % 2 ? 13 : 54, a = -Math.PI / 2 + (i * Math.PI) / 4;
            g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        g.closePath();
        g.fillStyle = '#ffffff';
        g.fill();
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, 28);
        gr.addColorStop(0, 'rgba(255,255,255,0.85)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.beginPath();
        g.arc(0, 0, 28, 0, Math.PI * 2);
        g.fill();
    }),
    // 圆润的水珠：尖头朝上，带高光
    droplet: sticker((g) => {
        g.beginPath();
        g.moveTo(0, -52);
        g.bezierCurveTo(12, -30, 38, -14, 38, 12);
        g.arc(0, 12, 38, 0, Math.PI);
        g.bezierCurveTo(-38, -14, -12, -30, 0, -52);
        g.closePath();
        const gr = g.createRadialGradient(-12, -2, 2, 0, 10, 46);
        gr.addColorStop(0, 'rgba(255,255,255,0.98)');
        gr.addColorStop(0.45, 'rgba(235,250,255,0.88)');
        gr.addColorStop(1, 'rgba(185,232,255,0.55)');
        g.fillStyle = gr;
        g.fill();
        g.lineWidth = 5;
        g.strokeStyle = 'rgba(255,255,255,0.9)';
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.95)';
        g.beginPath();
        g.ellipse(-14, -2, 8, 14, -0.5, 0, Math.PI * 2);
        g.fill();
    }),
    // 空心冲击光环：白色中空圈，加色混合后像一圈亮边
    ring: sticker((g) => {
        const gr = g.createRadialGradient(0, 0, 20, 0, 0, 58);
        gr.addColorStop(0, 'rgba(255,255,255,0)');
        gr.addColorStop(0.6, 'rgba(255,255,255,0.12)');
        gr.addColorStop(0.79, 'rgba(255,255,255,0.95)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.beginPath();
        g.arc(0, 0, 58, 0, Math.PI * 2);
        g.fill();
    }),
    // 亮面泡泡：半透明球体、亮边和两处高光
    bubble: sticker((g) => {
        g.beginPath();
        g.arc(0, 0, 50, 0, Math.PI * 2);
        const gr = g.createRadialGradient(-16, -18, 4, 0, 0, 52);
        gr.addColorStop(0, 'rgba(255,255,255,0.6)');
        gr.addColorStop(0.55, 'rgba(222,244,255,0.2)');
        gr.addColorStop(0.86, 'rgba(200,235,255,0.42)');
        gr.addColorStop(1, 'rgba(255,255,255,0.85)');
        g.fillStyle = gr;
        g.fill();
        g.lineWidth = 5;
        g.strokeStyle = 'rgba(255,255,255,0.85)';
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.95)';
        g.beginPath();
        g.ellipse(-20, -22, 15, 10, -0.7, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.arc(18, 20, 5, 0, Math.PI * 2);
        g.fill();
    }),
    // 弹走时散开的一团团绒毛
    puff: sticker((g) => {
        const r = g.createRadialGradient(0, 0, 0, 0, 0, 58);
        r.addColorStop(0, 'rgba(255,250,240,1)');
        r.addColorStop(0.55, 'rgba(250,240,224,0.9)');
        r.addColorStop(1, 'rgba(250,240,224,0)');
        g.fillStyle = r;
        g.beginPath();
        g.arc(0, 0, 58, 0, Math.PI * 2);
        g.fill();
    }),
    z: sticker((g) => {
        g.font = 'bold 96px ui-rounded, "Arial Rounded MT Bold", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 10;
        g.strokeStyle = '#ffffff';
        g.strokeText('z', 0, 4);
        g.fillStyle = '#7d8cff';
        g.fillText('z', 0, 4);
    }),
};
// 自带发光感的贴纸走加色混合
const ADDITIVE = { sparkle: true, ring: true, star2: true };
// burst 里不同贴纸的相对尺寸
const SIZE_K = { sparkle: 0.8, star2: 0.9, droplet: 0.75, bubble: 0.95, ring: 1.8 };
export function createEffects(scene) {
    const live = [];
    const pool = [];
    function emit(kind, pos, vel, { size = 0.16, life = 0.8, gravity, spin = 0, color, grow = false } = {}) {
        const s = pool.pop() ?? new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
        const ringKind = kind === 'ring';
        s.material.map = TEX[kind] ?? TEX.sparkle;
        s.material.color.set(color ?? '#ffffff');
        s.material.blending = ADDITIVE[kind] ? THREE.AdditiveBlending : THREE.NormalBlending;
        s.material.rotation = Math.random() * 0.6 - 0.3;
        s.material.opacity = 1;
        s.position.copy(pos);
        s.renderOrder = 20;
        s.userData = {
            vel: ringKind ? new THREE.Vector3() : vel.clone(),
            size,
            life,
            age: 0,
            gravity: ringKind ? 0 : gravity ?? (kind === 'bubble' ? 0.8 : -3),
            spin: ringKind ? 0 : spin,
            grow: grow || ringKind,
        };
        s.scale.setScalar(ringKind ? size * 0.25 : 0.001);
        scene.add(s);
        live.push(s);
        return s;
    }
    const v = new THREE.Vector3();
    // 戳一下：爱心、闪光等贴纸往外蹦
    function burst(pos, { count = 6, kinds = ['heart', 'sparkle'], speed = 2.4, size = 0.26 } = {}) {
        for (let i = 0; i < count; i++) {
            const a = Math.random() * Math.PI * 2;
            v.set(Math.cos(a), 1.2 + Math.random(), Math.sin(a)).normalize().multiplyScalar(speed * (0.6 + Math.random() * 0.6));
            const kind = kinds[i % kinds.length];
            emit(kind, pos, v, {
                size: size * (SIZE_K[kind] ?? 1) * (0.7 + Math.random() * 0.5),
                life: 0.6 + Math.random() * 0.4,
                spin: (Math.random() - 0.5) * 6,
            });
        }
    }
    // 噗地一下弹走：一圈绒毛团往外散，再加几颗星星
    function poof(pos, color) {
        const tint = new THREE.Color(color).lerp(WHITE, 0.6); // 淡一点，免得在暖色背景上发灰
        for (let i = 0; i < 14; i++) {
            const a = (i / 14) * Math.PI * 2 + Math.random() * 0.4;
            v.set(Math.cos(a), 0.4 + Math.random() * 0.8, Math.sin(a)).multiplyScalar(1.8 + Math.random() * 1.4);
            emit('puff', pos, v, { size: 0.42 + Math.random() * 0.24, life: 0.6 + Math.random() * 0.3, gravity: 0.6, color: tint });
        }
        for (let i = 0; i < 6; i++) {
            v.set(Math.random() - 0.5, 1.2, Math.random() - 0.5).normalize().multiplyScalar(2.6);
            emit(i % 2 ? 'star' : 'sparkle', pos, v, { size: 0.22, life: 0.7, spin: (Math.random() - 0.5) * 6 });
        }
    }
    // 睡着时头上冒的 z
    function zzz(pos) {
        v.set(0.15 + Math.random() * 0.1, 0.35, 0);
        emit('z', pos.clone().setY(pos.y + 0.15), v, { size: 0.2 + Math.random() * 0.08, life: 2.2, gravity: 0 });
    }
    // 水珠四溅：一圈小水珠加一圈向外扩散的光环
    function droplets(pos, color = '#ffffff', count = 8) {
        const tint = new THREE.Color(color).lerp(WHITE, 0.5);
        for (let i = 0; i < count; i++) {
            const a = (i / count) * Math.PI * 2 + Math.random() * 0.7;
            v.set(Math.cos(a), 0.7 + Math.random() * 1.2, Math.sin(a)).normalize().multiplyScalar(1.2 + Math.random() * 1.6);
            emit('droplet', pos, v, { size: 0.09 + Math.random() * 0.1, life: 0.42 + Math.random() * 0.3, gravity: -5, spin: (Math.random() - 0.5) * 3, color: tint });
        }
        ring(pos, color, { size: 0.72, life: 0.38 });
    }
    // 向外扩散的冲击光环：先快后慢放大并淡出
    function ring(pos, color = '#ffffff', { size = 0.9, life = 0.45 } = {}) {
        emit('ring', pos, v.set(0, 0, 0), { size, life, color });
    }
    // 亮晶晶的小星雨：往上蹦再慢慢飘落
    function sparkleRain(pos, count = 10) {
        for (let i = 0; i < count; i++) {
            const a = Math.random() * Math.PI * 2, sp = 0.7 + Math.random() * 1.4;
            v.set(Math.cos(a) * 0.6, 1.4 + Math.random() * 1.5, Math.sin(a) * 0.6).normalize().multiplyScalar(sp + 1);
            emit(i % 3 === 0 ? 'star2' : 'sparkle', pos, v, { size: 0.12 + Math.random() * 0.1, life: 0.9 + Math.random() * 0.5, gravity: -2.4, spin: (Math.random() - 0.5) * 4 });
        }
    }
    function update(dt) {
        for (let i = live.length - 1; i >= 0; i--) {
            const s = live[i], d = s.userData;
            d.age += dt;
            const k = d.age / d.life;
            if (k >= 1) {
                scene.remove(s);
                live.splice(i, 1);
                pool.push(s);
                continue;
            }
            d.vel.y += d.gravity * dt;
            d.vel.multiplyScalar(Math.exp(-dt * 2.5));
            s.position.addScaledVector(d.vel, dt);
            s.material.rotation += d.spin * dt;
            if (d.grow) {
                // 光环：快速外扩后慢慢变淡
                const e = 1 - Math.pow(1 - k, 2.4);
                s.scale.setScalar(d.size * (0.25 + 0.95 * e));
                s.material.opacity = 0.9 * (1 - k);
            }
            else {
                // 先弹大再慢慢缩小淡出
                const pop = k < 0.15 ? THREE.MathUtils.smootherstep(k / 0.15, 0, 1) * 1.25 : 1.25 - 0.25 * Math.min(1, (k - 0.15) / 0.2);
                s.scale.setScalar(d.size * pop * (1 - 0.3 * k));
                s.material.opacity = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
            }
        }
    }
    return { burst, poof, zzz, droplets, ring, sparkleRain, update };
}
// 晕的时候绕着头转的三颗小星星
export function createDizzyStars(scene) {
    const group = new THREE.Group();
    for (let i = 0; i < 3; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.star, transparent: true, depthWrite: false, toneMapped: false }));
        s.scale.setScalar(0.19);
        s.renderOrder = 20;
        group.add(s);
    }
    group.visible = false;
    scene.add(group);
    return {
        update(head, t, on) {
            group.visible = on;
            if (!on)
                return;
            group.position.copy(head);
            group.children.forEach((s, i) => {
                const a = t * 5 + (i * Math.PI * 2) / 3;
                s.position.set(Math.cos(a) * 0.4, Math.sin(a * 2) * 0.04, Math.sin(a) * 0.4);
            });
        },
        dispose() {
            group.removeFromParent();
            for (const s of group.children)
                s.material.dispose();
        },
    };
}
