// Offline-rendered sound effects. Every sound is pre-baked to a 44.1 kHz mono MP3 under
// public/assets/audio (see tools note in README) and played through fixed-size HTMLAudioElement
// pools: each track has its own 3-slot pool created once, replayed with currentTime = 0.
// Nothing is synthesized at runtime, so this stays compatible with mobile WebViews and the
// Douyin mini-game package rules.
const BASE = 'assets/audio/';
const POOL_SIZE = 3;
const MAX_VOICES = 12;
const PENTA = [0, 2, 4, 7, 9];
// Rendered pitch/note sets (must match the generated MP3 files).
const BOING_MIDIS = [64, 67, 69, 72, 74, 76, 79, 81, 84, 86, 89];
const CHIRP_MIDIS = [67, 69, 72, 74, 76, 79, 84];
const SQUISH_PITCHES = [153, 172, 182, 196, 204, 220, 229, 233, 257, 262, 294, 306, 320, 330, 392, 408, 523];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const noteHz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
function nearestMidi(pitch) {
    const m = 69 + 12 * Math.log2(Math.max(60, pitch) / 440);
    let best = Math.round(m);
    let bd = Infinity;
    for (let n = Math.round(m) - 12; n <= Math.round(m) + 12; n++) {
        if (!PENTA.includes(((n % 12) + 12) % 12))
            continue;
        const d = Math.abs(n - m);
        if (d < bd) {
            bd = d;
            best = n;
        }
    }
    return best;
}
function nearestIn(list, value) {
    let best = list[0];
    let bd = Infinity;
    for (const v of list) {
        const d = Math.abs(v - value);
        if (d < bd) {
            bd = d;
            best = v;
        }
    }
    return best;
}
function boingTrack(pitch) {
    const f = clamp(noteHz(nearestMidi(pitch)) * 2, 260, 1400);
    const midi = Math.round(69 + 12 * Math.log2(f / 440));
    return `boing-m${nearestIn(BOING_MIDIS, midi)}`;
}
function chirpTrack(pitch) {
    const f = clamp(noteHz(nearestMidi(pitch)) * 2, 300, 1200);
    const midi = Math.round(69 + 12 * Math.log2(f / 440));
    return `chirp-m${nearestIn(CHIRP_MIDIS, midi)}`;
}
function squishTrack(pitch) {
    const base = clamp(pitch, 90, 700);
    return `squish-${nearestIn(SQUISH_PITCHES, Math.round(base))}`;
}
function bubbleTrack(index) {
    const k = ((Math.floor(index) % 10) + 10) % 10;
    const midi = 72 + PENTA[k % 5] + 12 * Math.floor(k / 5);
    return `bubble-m${midi}`;
}
const pools = new Map();
let ready = false;
let muted = false;
let voices = 0;
function makeElement(url) {
    const el = new Audio(url);
    el.preload = 'auto';
    // Best-effort: let playbackRate shift pitch instead of only tempo (iOS 17.2+ / Chrome).
    try {
        el.preservesPitch = false;
        el.webkitPreservesPitch = false;
    }
    catch { /* ignore */ }
    return el;
}
// Fixed-size pool per track, created once on first use and reused for every playback.
function getPool(key) {
    let pool = pools.get(key);
    if (!pool) {
        const els = [];
        for (let i = 0; i < POOL_SIZE; i++)
            els.push(makeElement(BASE + key + '.mp3'));
        pool = { els, next: 0 };
        pools.set(key, pool);
    }
    return pool;
}
function claim(seconds) {
    if (!ready || muted || voices >= MAX_VOICES)
        return false;
    voices++;
    setTimeout(() => { voices = Math.max(0, voices - 1); }, seconds * 1000 + 80);
    return true;
}
function play(key, volume = 1, rate = 1) {
    if (!ready || muted)
        return;
    const pool = getPool(key);
    const el = pool.els[pool.next];
    pool.next = (pool.next + 1) % pool.els.length;
    el.volume = clamp(volume, 0, 1);
    el.playbackRate = rate;
    try {
        el.currentTime = 0;
    }
    catch { /* ignore */ }
    const p = el.play();
    if (p && typeof p.catch === 'function')
        p.catch(() => { });
}
function pausePoolEls() {
    for (const pool of pools.values()) {
        for (const el of pool.els) {
            try {
                el.pause();
            }
            catch { /* ignore */ }
        }
    }
}
export function initAudio() {
    if (ready)
        return;
    ready = true;
    // Warm the most frequent tracks right after the first user gesture.
    getPool('uiClick');
    getPool('pop-1');
    getPool('pop-2');
}
// Master mute toggle; remembered across initAudio() calls.
export function setMuted(v) {
    muted = !!v;
    if (muted) {
        pausePoolEls();
        stopStretch();
    }
}
// Rubber jelly "boing": elastic thump, wobbling pitch-bent note and a bright squeaky overtone.
export function boing(pitch = 300, strength = 0.6) {
    const s = clamp(strength, 0, 1);
    if (!claim(0.42))
        return;
    play(boingTrack(pitch), Math.min(1, 0.35 + 0.75 * s));
}
// Candy "pom": quick elastic thump, squeaky upward triangle chirp and a sweet high sparkle.
export function pop() {
    if (!claim(0.38))
        return;
    play(Math.random() < 0.5 ? 'pop-1' : 'pop-2', 1, 0.97 + Math.random() * 0.06);
}
// Wet rubbery squelch + pitch-bending squeak while pressing, squashing or dragging.
export function squish(pitch = 300, strength = 0.6) {
    const s = clamp(strength, 0, 1);
    if (!claim(0.3))
        return;
    play(squishTrack(pitch), Math.min(1, 0.45 + 0.85 * s));
}
// Crisp plastic bubble pop; `index` steps up a pentatonic scale so rapid pops sound musical.
export function bubblePop(index = 0) {
    if (!claim(0.25))
        return;
    play(bubbleTrack(index));
}
// Soft quick cascade of rising bloops/inflates: bubbles filling back in.
export function bubbleRefill() {
    if (!claim(0.6))
        return;
    play(Math.random() < 0.5 ? 'refill-1' : 'refill-2');
}
// Soft UI blip.
export function uiClick() {
    if (!claim(0.09))
        return;
    play('uiClick', 1, 0.96 + Math.random() * 0.08);
}
// Quiet contented coo while petting.
export function petChirp(pitch = 300) {
    if (!claim(0.3))
        return;
    play(chirpTrack(pitch));
}
const NOOP_STRETCH = { set(_a) { }, stop() { } };
let stretchEl = null;
let stretchToken = 0;
function stopStretch() {
    stretchToken++;
    if (stretchEl) {
        try {
            stretchEl.pause();
        }
        catch { /* ignore */ }
    }
}
// Rubber stretching: a looping pre-baked texture whose volume and rate follow the stretch amount.
export function startStretch() {
    if (!ready || muted || voices >= MAX_VOICES)
        return NOOP_STRETCH;
    voices++;
    if (!stretchEl) {
        stretchEl = makeElement(BASE + 'stretch.mp3');
        stretchEl.loop = true;
    }
    const el = stretchEl;
    const token = ++stretchToken;
    el.volume = 0.06;
    el.playbackRate = 0.88;
    try {
        el.currentTime = 0;
    }
    catch { /* ignore */ }
    const p = el.play();
    if (p && typeof p.catch === 'function')
        p.catch(() => { });
    let done = false;
    return {
        set(a) {
            if (done || token !== stretchToken)
                return;
            a = clamp(a, 0, 1);
            el.volume = muted ? 0 : 0.06 + 0.34 * a;
            el.playbackRate = 0.88 + 0.5 * a;
        },
        stop() {
            if (done)
                return;
            done = true;
            el.volume = 0;
            setTimeout(() => {
                if (token === stretchToken) {
                    try {
                        el.pause();
                    }
                    catch { /* ignore */ }
                }
            }, 40);
            voices = Math.max(0, voices - 1);
        },
    };
}
// Basket rattle: a filtered noise swish plus staggered soft thumps.
export function shakeSound() {
    if (!claim(0.9))
        return;
    play(Math.random() < 0.5 ? 'shake-1' : 'shake-2');
}
if (typeof document !== 'undefined') {
    // Pause anything still sounding when the page goes to the background.
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            pausePoolEls();
            stopStretch();
        }
    });
}
