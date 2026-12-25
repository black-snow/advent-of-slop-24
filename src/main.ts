// The Deep — a bioluminescent light show that reacts to sound.
// Day 24 of Advent of AI Slop: "Dancing lights".

const canvasEl = document.querySelector<HTMLCanvasElement>('#sea');
if (canvasEl === null) throw new Error('Missing #sea canvas');
const canvas: HTMLCanvasElement = canvasEl;
const ctxOrNull = canvas.getContext('2d');
if (ctxOrNull === null) throw new Error('Canvas 2D unavailable');
const ctx: CanvasRenderingContext2D = ctxOrNull;

let W = 0;
let H = 0;

function resize(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  seedSnow();
  seedParticles();
  seedPens();
  orns.length = 0;
  makeVignette();
}

// ---------------------------------------------------------------- audio bands

const bands = { low: 0, mid: 0, high: 0, level: 0 };
let swell = 0; // slow bass swell: fast attack, long release
let quiet = 1; // eases toward lifeless as ornaments pile up
let analyser: AnalyserNode | null = null;
let freqData = new Uint8Array(0);

async function initAudio(): Promise<boolean> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ac = new AudioContext();
    const src = ac.createMediaStreamSource(stream);
    analyser = ac.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.55;
    src.connect(analyser);
    freqData = new Uint8Array(analyser.frequencyBinCount);
    return true;
  } catch {
    return false;
  }
}

function approach(cur: number, target: number, up: number, down: number, dt: number): number {
  const k = target > cur ? up : down;
  return cur + (target - cur) * Math.min(1, k * dt);
}

function sampleAudio(t: number, dt: number): void {
  let low: number;
  let mid: number;
  let high: number;
  if (analyser !== null) {
    analyser.getByteFrequencyData(freqData);
    const n = freqData.length;
    const loEnd = Math.max(1, Math.floor(n * 0.02)); // ~0-500 Hz
    const midEnd = Math.max(loEnd + 1, Math.floor(n * 0.15)); // ~500 Hz-3.5 kHz
    let lo = 0;
    let md = 0;
    let hi = 0;
    for (let i = 0; i < loEnd; i++) lo += freqData[i] ?? 0;
    for (let i = loEnd; i < midEnd; i++) md += freqData[i] ?? 0;
    for (let i = midEnd; i < n; i++) hi += freqData[i] ?? 0;
    low = lo / loEnd / 255;
    mid = md / (midEnd - loEnd) / 255;
    high = hi / (n - midEnd) / 255;
    // Mics are quiet: lift the signal.
    low = Math.min(1, low * 2.2);
    mid = Math.min(1, mid * 2.6);
    high = Math.min(1, high * 3.2);
  } else {
    // Ambient mode: the deep breathes on its own.
    low = 0.22 + 0.16 * Math.sin(t * 0.11) + 0.08 * Math.sin(t * 0.043 + 2);
    mid = 0.18 + 0.12 * Math.sin(t * 0.07 + 1) + 0.06 * Math.sin(t * 0.19);
    high = 0.12 + 0.1 * Math.sin(t * 0.13 + 4) + 0.07 * Math.sin(t * 0.37);
  }
  bands.low = approach(bands.low, low, 14, 3, dt);
  bands.mid = approach(bands.mid, mid, 10, 3, dt);
  bands.high = approach(bands.high, high, 16, 4, dt);
  bands.level = approach(bands.level, (low + mid + high) / 3, 8, 2.5, dt);
  swell = approach(swell, low, 10, 0.9, dt);
  // The more ornaments dropped, the quieter and darker the ocean gets;
  // ease slowly toward the target so it ramps, and to nothing at all.
  const target = Math.max(0, 1 - orns.length * 0.02);
  quiet += (target - quiet) * Math.min(1, dt * 0.05);
  bands.low *= quiet;
  bands.mid *= quiet;
  bands.high *= quiet;
  bands.level *= quiet;
  swell *= quiet;
}

// ---------------------------------------------------------------- ornaments

type OrnKind = 0 | 1 | 2 | 3; // ball, star, tree, gift

interface Orn {
  kind: OrnKind;
  x: number;
  y: number;
  r: number;
  rot: number;
  vrot: number;
  vx: number;
  vy: number;
  sway: number;
  landed: boolean;
  rest: number;
}

// Collision radii per kind, so trees and gifts do not interpenetrate.
const ORN_CR = [1, 1, 1.25, 1.15];

const orns: Orn[] = [];

function dropOrnament(x: number): void {
  const r = 6 + Math.random() * 8;
  orns.push({
    kind: Math.floor(Math.random() * 4) as OrnKind,
    x,
    y: -r * 2,
    r,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.8,
    vx: (Math.random() - 0.5) * 30,
    vy: 25 + Math.random() * 25,
    sway: Math.random() * Math.PI * 2,
    landed: false,
    rest: 0,
  });
}

function updateOrns(t: number, dt: number): void {
  for (const o of orns) {
    if (o.landed) continue;
    o.vy = Math.min(o.vy + 60 * dt, 60);
    // Minor random horizontal wander while sinking.
    o.vx += Math.sin(t * 1.7 + o.sway) * 14 * dt;
    o.vx *= 0.99;
    o.x += o.vx * dt;
    o.y += o.vy * dt;
    o.rot += o.vrot * dt;

    let contact = false;
    if (o.y > H - o.r) {
      o.y = H - o.r;
      o.vy *= 0.5;
      o.vx *= 0.9;
      contact = true;
    }
    // Circle collision against the settled pile: roll off, stack on top.
    const ocr = o.r * ORN_CR[o.kind]!;
    for (const s of orns) {
      if (s === o || !s.landed) continue;
      const dx = o.x - s.x;
      const dy = o.y - s.y;
      const rr = ocr + s.r * ORN_CR[s.kind]!;
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        o.x = s.x + nx * rr;
        o.y = s.y + ny * rr;
        const vn = o.vx * nx + o.vy * ny;
        if (vn < 0) {
          o.vx -= nx * vn;
          o.vy -= ny * vn;
          // Nudge to whichever side it landed on, so mounds spread
          // instead of stacking into towers.
          o.vx += (o.x >= s.x ? 1 : -1) * 7;
        }
        // Friction: kill tangential slide so ornaments stay where they land.
        o.vx *= 0.6;
        o.vy *= 0.8;
        contact = true;
      }
    }
    o.rest = contact ? o.rest + dt : 0;
    if (contact && o.rest > 0.25 && Math.hypot(o.vx, o.vy) < 12) {
      o.landed = true;
      o.vx = 0;
      o.vy = 0;
    }
  }
}

function starPath(x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.45;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const sx = x + Math.cos(a) * rr;
    const sy = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
}

function drawOrns(t: number): void {
  for (const o of orns) {
    const x = o.x;
    const y = o.y;
    // Faint glow so they read in the dark.
    ctx.globalCompositeOperation = 'lighter';
    glow(SPRITES[ORN_GLOW[o.kind]!]!, x, y, o.r * 1.8, 0.25);
    ctx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(o.landed ? o.rot * 0.2 : o.rot);
    if (o.kind === 0) {
      ctx.beginPath();
      ctx.arc(0, 0, o.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(200,55,70,0.9)';
      ctx.fill();
      ctx.fillStyle = 'rgba(230,200,110,0.8)';
      ctx.fillRect(-o.r * 0.25, -o.r - 3, o.r * 0.5, 4);
      ctx.fillStyle = 'rgba(255,235,190,0.7)';
      ctx.beginPath();
      ctx.arc(-o.r * 0.3, -o.r * 0.3, o.r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    } else if (o.kind === 1) {
      starPath(0, 0, o.r * 1.2);
      ctx.fillStyle = 'rgba(255,190,80,0.75)';
      ctx.fill();
    } else if (o.kind === 2) {
      ctx.fillStyle = 'rgba(45,130,85,0.9)';
      for (let k = 0; k < 3; k++) {
        const w = o.r * (1.4 - k * 0.35);
        const yy = o.r * (0.6 - k * 0.7);
        ctx.beginPath();
        ctx.moveTo(-w, yy + o.r * 0.5);
        ctx.lineTo(w, yy + o.r * 0.5);
        ctx.lineTo(0, yy - o.r * 0.6);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,225,130,0.8)';
      ctx.beginPath();
      ctx.arc(0, -o.r * 1.1, o.r * 0.18, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(180,50,65,0.9)';
      ctx.fillRect(-o.r, -o.r * 0.8, o.r * 2, o.r * 1.6);
      ctx.strokeStyle = 'rgba(255,220,120,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -o.r * 0.8);
      ctx.lineTo(0, o.r * 0.8);
      ctx.moveTo(-o.r, 0);
      ctx.lineTo(o.r, 0);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- glow sprites

function makeSprite(r: number, g: number, b: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const s = c.getContext('2d')!;
  const grad = s.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.12, `rgba(${r},${g},${b},0.7)`);
  grad.addColorStop(0.4, `rgba(${r},${g},${b},0.18)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  s.fillStyle = grad;
  s.fillRect(0, 0, 32, 32);
  return c;
}

// Teal, cyan-blue, rare pink, rare amber.
const SPRITES = [
  makeSprite(120, 255, 220), // teal
  makeSprite(96, 170, 255), // blue
  makeSprite(255, 116, 196), // pink
  makeSprite(255, 196, 96), // amber
  makeSprite(120, 255, 150), // green
];
const ORN_GLOW = [2, 3, 4, 3]; // ball, star, tree, gift

function glow(img: HTMLCanvasElement, x: number, y: number, r: number, a: number): void {
  if (a <= 0.01 || r <= 0) return;
  ctx.globalAlpha = Math.min(1, a);
  ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
}

function pickSprite(): number {
  const r = Math.random();
  if (r < 0.55) return 0;
  if (r < 0.9) return 1;
  return r < 0.96 ? 2 : 3;
}

// ---------------------------------------------------------------- plankton swarm

const MAX_P = 1600;
const px = new Float32Array(MAX_P);
const py = new Float32Array(MAX_P);
const pvx = new Float32Array(MAX_P);
const pvy = new Float32Array(MAX_P);
const pphase = new Float32Array(MAX_P);
const pspeed = new Float32Array(MAX_P);
const psize = new Float32Array(MAX_P);
const psprite = new Uint8Array(MAX_P);
const pflash = new Float32Array(MAX_P);
const pHX = new Float32Array(MAX_P);
const pHY = new Float32Array(MAX_P);
let pcount = 0;

function seedParticles(): void {
  pcount = Math.min(MAX_P, Math.round((W * H) / 1900));
  for (let i = 0; i < pcount; i++) {
    px[i] = Math.random() * W;
    py[i] = Math.random() * H;
    const a = Math.random() * Math.PI * 2;
    const v = 2 + Math.random() * 7;
    pvx[i] = Math.cos(a) * v;
    pvy[i] = Math.sin(a) * v;
    pphase[i] = Math.random() * Math.PI * 2;
    pspeed[i] = 0.4 + Math.random() * 1.6;
    psize[i] = 0.5 + Math.random() * 1.3;
    psprite[i] = pickSprite();
    pflash[i] = 0;
    pHX[i] = px[i]!;
    pHY[i] = py[i]!;
  }
}

function drawParticles(t: number, dt: number, stir: number): void {
  const glow = 0.2 * quiet + bands.level * 0.95 + swell * 0.7;
  const sparkle = bands.high * 0.05;
  for (let i = 0; i < pcount; i++) {
    let x = (px[i] ?? 0) + (pvx[i] ?? 0) * dt;
    let y = (py[i] ?? 0) + (pvy[i] ?? 0) * dt;
    // The pointer drags a current through the swarm.
    if (stir > 0.02) {
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 25600) {
        const d = Math.sqrt(d2) + 1;
        const f = (1 - Math.sqrt(d2) / 160) * stir;
        x += pointer.vx * f * 0.22 + (dx / d) * f * 5 * dt;
        y += pointer.vy * f * 0.22 + (dy / d) * f * 5 * dt;
      }
    }
    // Weak spring home, so cleared patches flow back in.
    x += (pHX[i]! - x) * 0.5 * dt;
    y += (pHY[i]! - y) * 0.5 * dt;
    if (x < -20) {
      x += W + 40;
      pHX[i]! += W + 40;
    } else if (x > W + 20) {
      x -= W + 40;
      pHX[i]! -= W + 40;
    }
    if (y < -20) {
      y += H + 40;
      pHY[i]! += H + 40;
    } else if (y > H + 20) {
      y -= H + 40;
      pHY[i]! -= H + 40;
    }
    px[i] = x;
    py[i] = y;

    pphase[i] = (pphase[i] ?? 0) + (pspeed[i] ?? 0) * (1 + bands.mid) * dt;
    const blink = 0.5 + 0.5 * Math.sin(pphase[i] ?? 0);
    let b = blink * blink * blink * glow * (0.55 + (psize[i] ?? 0));
    if (Math.random() < sparkle) pflash[i] = 1;
    const f = Math.max(0, (pflash[i] ?? 0) - dt * 2.5);
    pflash[i] = f;
    b += f * 1.6;
    if (b < 0.02) continue;

    const size = (psize[i] ?? 1) * (1.1 + b * 2.3);
    ctx.globalAlpha = Math.min(1, b * 0.85);
    ctx.drawImage(SPRITES[psprite[i] ?? 0]!, x - size, y - size, size * 2, size * 2);
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- pointer and bursts

const pointer = { x: -9999, y: -9999, vx: 0, vy: 0 };
let onSpike: ((x: number, y: number) => void) | null = null;
let prevLevel = 0;
let burstCool = 0;

canvas.addEventListener('pointermove', (e) => {
  if (pointer.x > -1000) {
    pointer.vx += e.clientX - pointer.x;
    pointer.vy += e.clientY - pointer.y;
  }
  pointer.x = e.clientX;
  pointer.y = e.clientY;
});
canvas.addEventListener('pointerdown', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  dropOrnament(e.clientX);
  // Kick the swarm outward from the tap.
  for (let i = 0; i < pcount; i++) {
    const dx = px[i]! - e.clientX;
    const dy = py[i]! - e.clientY;
    const d = Math.hypot(dx, dy);
    if (d < 150) {
      px[i]! += (dx / (d + 1)) * (1 - d / 150) * 16;
      py[i]! += (dy / (d + 1)) * (1 - d / 150) * 16;
    }
  }
});

function triggerBurst(x: number, y: number): void {
  addBurst(x, y);
  onSpike?.(x, y);
}

interface Burst {
  x: number;
  y: number;
  age: number;
  ox: Float32Array;
  oy: Float32Array;
}
const bursts: Burst[] = [];

function addBurst(x: number, y: number): void {
  const n = 26;
  const b: Burst = { x, y, age: 0, ox: new Float32Array(n), oy: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.pow(Math.random(), 0.6) * 95;
    b.ox[i] = Math.cos(a) * r;
    b.oy[i] = Math.sin(a) * r * 0.7;
  }
  bursts.push(b);
}

function drawBursts(dt: number): void {
  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i]!;
    b.age += dt;
    const p = b.age / 1.6;
    if (p >= 1) {
      bursts.splice(i, 1);
      continue;
    }
    const grow = 0.6 + 1.2 * p;
    const a = (1 - p) * (1 - p) * 0.5;
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < b.ox.length; k++) {
      glow(SPRITES[0]!, b.x + b.ox[k]! * grow, b.y + b.oy[k]! * grow, 2 + 3 * (1 - p), a * (0.5 + 0.5 * Math.sin(k * 2.7)));
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------- marine snow

const SNOW = 130;
const sx = new Float32Array(SNOW);
const sy = new Float32Array(SNOW);
const sv = new Float32Array(SNOW);
const ss = new Float32Array(SNOW);

function seedSnow(): void {
  for (let i = 0; i < SNOW; i++) {
    sx[i] = Math.random() * W;
    sy[i] = Math.random() * H;
    sv[i] = 3 + Math.random() * 8;
    ss[i] = 0.5 + Math.random() * 1.1;
  }
}

function drawSnow(dt: number): void {
  ctx.fillStyle = 'rgba(160,200,210,0.10)';
  for (let i = 0; i < SNOW; i++) {
    let y = (sy[i] ?? 0) + (sv[i] ?? 0) * dt;
    let x = (sx[i] ?? 0) + Math.sin(y * 0.01 + i) * 2 * dt;
    if (y > H + 4) {
      y = -4;
      x = Math.random() * W;
    }
    sy[i] = y;
    sx[i] = x;
    ctx.fillRect(x, y, ss[i] ?? 1, ss[i] ?? 1);
  }
}

// ---------------------------------------------------------------- jellyfish

interface Jelly {
  x: number;
  y: number;
  r: number;
  phase: number;
  hue: number;
  bw: number; // bell width factor
  bh: number; // bell height factor
  tent: number;
  tl: number; // tentacle length factor
  age: number;
  life: number;
  fade: number;
  alive: boolean;
  wait: number;
}
const JELLY_MAX = 6;
const jellies: Jelly[] = [];

function newJelly(j: Jelly): void {
  j.r = Math.min(W, H) * (0.035 + 0.075 * Math.random());
  j.x = W * (0.1 + 0.8 * Math.random());
  j.y = H + j.r * 3;
  j.phase = Math.random() * Math.PI * 2;
  j.hue = Math.random() < 0.6 ? 0 : 1;
  j.bw = 0.75 + 0.6 * Math.random();
  j.bh = 0.7 + 0.8 * Math.random();
  j.tent = 4 + Math.floor(Math.random() * 5);
  j.tl = 2 + 1.6 * Math.random();
  j.age = 0;
  j.life = 30 + Math.random() * 60;
  j.fade = 0;
  j.alive = true;
  j.wait = 0;
}

function seedJellies(): void {
  jellies.length = 0;
  for (let i = 0; i < JELLY_MAX; i++) {
    jellies.push({
      x: 0, y: 0, r: 0, phase: 0, hue: 0, bw: 1, bh: 1, tent: 5, tl: 2,
      age: 0, life: 1, fade: 0, alive: false,
      wait: 1 + i * 4 + Math.random() * 14,
    });
  }
}

function drawJellies(t: number, dt: number): void {
  // Sound lights them from within; in silence they are dark shapes.
  const energy = Math.min(1, bands.mid * 0.9 + bands.level * 0.6 + swell * 0.4);
  for (const j of jellies) {
    if (!j.alive) {
      j.wait -= dt;
      if (j.wait <= 0) newJelly(j);
      continue;
    }
    j.age += dt;
    j.fade += Math.max(-dt / 3, Math.min(dt / 3, quiet - j.fade));
    j.phase += dt * (0.7 + bands.mid * 2.6);
    j.y -= dt * (4 + bands.mid * 10);
    j.x += Math.sin(t * 0.13 + j.phase) * 3 * dt;
    // End of life only once surfaced above the top edge, never mid-view;
    // faded out by proximity so tentacles do not pop.
    if (j.age > j.life) j.fade = Math.min(j.fade, Math.max(0, (j.y + j.r * 4) / (j.r * 4)));
    if (j.age > j.life && j.y < -j.r * 4) {
      j.alive = false;
      j.wait = 5 + Math.random() * 22;
      continue;
    }
    if (j.y < -j.r * 5) {
      newJelly(j); // surfaces: reappear below as a new shape
      continue;
    }
    const pulse = 0.5 + 0.5 * Math.sin(j.phase);
    const rw = j.r * j.bw * (1 + 0.16 * pulse);
    const rh = j.r * j.bh * (1 - 0.16 * pulse);
    const c = j.hue === 0 ? '140,230,255' : '190,150,255';
    const a = j.fade;

    // Dark bell, lit from within by sound.
    ctx.beginPath();
    ctx.moveTo(j.x - rw, j.y);
    ctx.bezierCurveTo(j.x - rw, j.y - rh * 1.5, j.x + rw, j.y - rh * 1.5, j.x + rw, j.y);
    ctx.bezierCurveTo(j.x + rw * 0.6, j.y + rh * 0.35, j.x - rw * 0.6, j.y + rh * 0.35, j.x - rw, j.y);
    ctx.closePath();
    ctx.fillStyle = `rgba(2,8,14,${0.55 * a})`;
    ctx.fill();
    // The pulse modulates light as well as size, so saturation never
    // flattens it: jellies keep breathing even at maxed input.
    const beat = 0.65 + 0.35 * pulse;
    const grad = ctx.createRadialGradient(j.x, j.y - rh * 0.5, rh * 0.05, j.x, j.y, rw * 1.5);
    grad.addColorStop(0, `rgba(${c},${(0.06 + 0.5 * energy * beat + 0.12 * pulse) * a})`);
    grad.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = `rgba(${c},${(0.06 + 0.3 * energy) * beat * a})`;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Tentacles.
    ctx.strokeStyle = `rgba(${c},${(0.05 + 0.18 * energy) * beat * a})`;
    for (let k = 0; k < j.tent; k++) {
      const ox = (k / (j.tent - 1) - 0.5) * rw * 1.4;
      ctx.beginPath();
      ctx.moveTo(j.x + ox, j.y + rh * 0.2);
      ctx.quadraticCurveTo(
        j.x + ox + Math.sin(t * 1.3 + k * 1.7 + j.phase) * j.r * 0.5,
        j.y + j.r * j.tl * 0.7,
        j.x + ox + Math.sin(t * 0.9 + k * 2.3) * j.r * 0.8,
        j.y + j.r * j.tl * (1.1 + 0.3 * pulse),
      );
      ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------- siphonophore

const siph = { x: 0, y: 0, ang: 0, seeded: false };

function drawSiphonophore(t: number, dt: number): void {
  if (!siph.seeded) {
    siph.x = W * 0.3;
    siph.y = H * 0.35;
    siph.ang = Math.random() * Math.PI * 2;
    siph.seeded = true;
  }
  siph.ang += (Math.random() - 0.5) * dt * 1.4;
  const sp = 8 + 10 * bands.mid;
  siph.x += Math.cos(siph.ang) * sp * dt;
  siph.y += Math.sin(siph.ang) * sp * dt;
  const m = 70;
  if (siph.x < m) { siph.x = m; siph.ang = Math.PI - siph.ang; }
  if (siph.x > W - m) { siph.x = W - m; siph.ang = Math.PI - siph.ang; }
  if (siph.y < m) { siph.y = m; siph.ang = -siph.ang; }
  if (siph.y > H - m) { siph.y = H - m; siph.ang = -siph.ang; }

  const segs = 26;
  const segLen = Math.min(W, H) * 0.02;
  let a = siph.ang + Math.PI;
  let cx = siph.x;
  let cy = siph.y;
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < segs; i++) {
    a += Math.sin(t * 1.6 + i * 0.4) * 0.15;
    cx += Math.cos(a) * segLen;
    cy += Math.sin(a) * segLen;
    // A wave of flashes runs along the chain, faster with the mids.
    const w = Math.max(0, Math.sin(i * 0.5 - t * (1.5 + 3 * bands.mid)));
    const b = (0.15 + 0.85 * w * w * w * (0.45 + 0.7 * bands.level + 0.5 * swell)) * quiet;
    glow(SPRITES[0]!, cx, cy, 2.5 + 3.5 * b, b * 0.8);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- comb jelly

const comb = { x: 0, y: 0, seeded: false };

function drawComb(t: number, dt: number): void {
  if (!comb.seeded) {
    comb.x = W * 0.72;
    comb.y = H * 0.4;
    comb.seeded = true;
  }
  const r = Math.min(W, H) * 0.05;
  comb.y -= dt * (3 + 4 * bands.mid);
  comb.x += Math.sin(t * 0.11) * 4 * dt;
  if (comb.y < -r * 4) {
    comb.y = H + r * 3;
    comb.x = W * (0.15 + 0.7 * Math.random());
  }

  ctx.save();
  ctx.globalAlpha = quiet;
  ctx.translate(comb.x, comb.y);
  ctx.rotate(Math.sin(t * 0.3) * 0.3);
  // Dark, transparent body.
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.7, r, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(6,14,20,0.5)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(150,220,255,0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // Ciliary combs shimmer rainbow on the highs, clipped to the body.
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.7, r, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 8; k++) {
    const shim = 0.5 + 0.5 * Math.sin(t * 14 + k * 1.9);
    const a = 0.04 + 0.5 * bands.high * shim;
    if (a < 0.02) continue;
    ctx.strokeStyle = `hsla(${(180 + k * 30 + t * 30) % 360},90%,70%,${a})`;
    ctx.lineWidth = 1.5;
    const x = (k / 7 - 0.5) * r * 1.2;
    ctx.beginPath();
    for (let d = 0; d < 6; d++) {
      const y = (d / 5 - 0.5) * r * 1.6;
      ctx.moveTo(x, y);
      ctx.lineTo(x + r * 0.14, y);
    }
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
}

// ---------------------------------------------------------------- atolla jelly

const atolla = { x: 0, y: 0, seeded: false, alarm: -1, cool: 0 };

function drawAtolla(t: number, dt: number): void {
  if (!atolla.seeded) {
    atolla.x = W * 0.2;
    atolla.y = H * 0.55;
    atolla.seeded = true;
  }
  if (quiet <= 0.02) return;
  atolla.y -= dt * (2 + 3 * bands.mid);
  ctx.save();
  ctx.globalAlpha = quiet;
  atolla.x += Math.sin(t * 0.09 + 2) * 3 * dt;
  if (atolla.y < -60) {
    atolla.y = H + 50;
    atolla.x = W * (0.1 + 0.8 * Math.random());
  }
  const r = Math.min(W, H) * 0.045;

  // Loud sound trips the alarm: a rotating pink band.
  if (atolla.alarm < 0) {
    atolla.cool -= dt;
    if (atolla.cool <= 0 && bands.level > 0.5) atolla.alarm = 3.5;
  } else {
    atolla.alarm -= dt;
    if (atolla.alarm < 0) atolla.cool = 6 + Math.random() * 6;
  }

  // Dark bell and trailing filament.
  ctx.beginPath();
  ctx.ellipse(atolla.x, atolla.y, r, r * 0.8, 0, Math.PI, 0);
  ctx.quadraticCurveTo(atolla.x, atolla.y + r * 0.3, atolla.x - r, atolla.y);
  ctx.fillStyle = 'rgba(26,4,10,0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(200,80,110,0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(atolla.x, atolla.y + r * 0.2);
  ctx.quadraticCurveTo(
    atolla.x + Math.sin(t * 0.8) * r,
    atolla.y + r * 2.5,
    atolla.x + Math.sin(t * 0.6) * r * 1.5,
    atolla.y + r * 4.5,
  );
  ctx.strokeStyle = 'rgba(200,80,110,0.18)';
  ctx.stroke();
  ctx.restore();

  if (atolla.alarm >= 0) {
    const env = Math.sin(Math.PI * (atolla.alarm / 3.5)) * quiet;
    const elapsed = 3.5 - atolla.alarm;
    ctx.globalCompositeOperation = 'lighter';
    // Bell glows pink from within...
    const g = ctx.createRadialGradient(atolla.x, atolla.y, 0, atolla.x, atolla.y, r * 1.2);
    g.addColorStop(0, `rgba(255,90,150,${0.35 * env})`);
    g.addColorStop(1, 'rgba(255,90,150,0)');
    ctx.fillStyle = g;
    ctx.fillRect(atolla.x - r * 1.2, atolla.y - r * 1.2, r * 2.4, r * 2.4);
    // ...and pulses full rings outward, staggered.
    for (let k = 0; k < 3; k++) {
      const q = (elapsed / 0.9 + k / 3) % 1;
      const a = Math.sin(Math.PI * q) * 0.4 * env;
      if (a <= 0.02) continue;
      ctx.strokeStyle = `rgba(255,90,150,${a})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(atolla.x, atolla.y, r * (1.1 + 2.4 * q), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

// ---------------------------------------------------------------- lanternfish school

const LANT = 48;
const lAng = new Float32Array(LANT);
const lRad = new Float32Array(LANT);
const lSpd = new Float32Array(LANT);
const school = { x: 0, y: 0, ang: 0, scatter: 0, seeded: false };

function seedSchool(): void {
  for (let i = 0; i < LANT; i++) {
    lAng[i] = Math.random() * Math.PI * 2;
    lRad[i] = 10 + Math.random() * 55;
    lSpd[i] = 0.5 + Math.random() * 1.2;
  }
  school.x = W * 0.5;
  school.y = H * 0.4;
  school.ang = Math.random() * Math.PI * 2;
  school.seeded = true;
}

function drawSchool(t: number, dt: number): void {
  if (!school.seeded) seedSchool();
  school.ang += (Math.random() - 0.5) * dt * 0.9;
  const sp = 10 + 14 * bands.mid;
  school.x += Math.cos(school.ang) * sp * dt;
  school.y += Math.sin(school.ang) * sp * 0.6 * dt;
  const m = 90;
  if (school.x < m) {
    school.x = m;
    school.ang = Math.PI - school.ang;
  }
  if (school.x > W - m) {
    school.x = W - m;
    school.ang = Math.PI - school.ang;
  }
  if (school.y < m) {
    school.y = m;
    school.ang = -school.ang;
  }
  if (school.y > H - m) {
    school.y = H - m;
    school.ang = -school.ang;
  }
  // Loud spikes scatter the school.
  school.scatter = Math.max(0, school.scatter - dt * 0.7);
  const spread = 1 + school.scatter * 1.8;

  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < LANT; i++) {
    const a = lAng[i]! + t * lSpd[i]!;
    const r = lRad[i]! * spread;
    const x = school.x + Math.cos(a) * r;
    const y = school.y + Math.sin(a) * r * 0.6;
    // A flash wave runs through the school.
    const w = Math.max(0, Math.sin(i * 0.3 - t * 3));
    const b = (0.15 + 0.85 * w * w * (0.4 + 0.7 * bands.level + 0.5 * swell)) * quiet;
    glow(SPRITES[1]!, x, y, 1.5 + 2.2 * b, b * 0.9);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

onSpike = () => {
  school.scatter = 1;
};

// ---------------------------------------------------------------- frilled shark

const FRILL = 26;
const frill = { active: false, x: 0, y: 0, dir: 1, speed: 0, next: 18 };

function frillPoint(i: number, t: number, seg: number): [number, number] {
  return [
    frill.x - frill.dir * i * seg * 0.5,
    frill.y + Math.sin(t * 1.6 - i * 0.4) * (i / FRILL) * seg * 2.2,
  ];
}

function updateFrill(dt: number): void {
  if (!frill.active) {
    frill.next -= dt;
    if (frill.next <= 0) {
      frill.active = true;
      frill.dir = Math.random() < 0.5 ? 1 : -1;
      frill.y = H * (0.3 + 0.45 * Math.random());
      frill.x = frill.dir === 1 ? -120 : W + 120;
      frill.speed = 26 + 14 * Math.random();
    }
    return;
  }
  frill.x += frill.dir * frill.speed * dt;
  if ((frill.dir === 1 && frill.x > W + 120) || (frill.dir === -1 && frill.x < -120)) {
    frill.active = false;
    frill.next = 30 + Math.random() * 30;
  }
}

function drawFrill(t: number): void {
  if (!frill.active || quiet <= 0.02) return;
  const seg = Math.min(W, H) * 0.035;
  ctx.save();
  ctx.globalAlpha = quiet;
  // Tapering body of overlapping discs, undulating toward the tail.
  ctx.fillStyle = 'rgba(4,11,17,0.9)';
  for (let i = FRILL - 1; i >= 0; i--) {
    const [x, y] = frillPoint(i, t, seg);
    const r = Math.max(0.6, seg * 0.5 * (1 - (i / FRILL) * 0.85));
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Faint light line along the flank.
  ctx.beginPath();
  for (let i = 0; i < FRILL; i++) {
    const [x, y] = frillPoint(i, t, seg);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = 'rgba(120,220,230,0.07)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const [hx, hy] = frillPoint(0, t, seg);
  ctx.beginPath();
  ctx.arc(hx + frill.dir * seg * 0.2, hy - seg * 0.15, seg * 0.08, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(150,220,230,0.3)';
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- anglerfish

interface Angler {
  active: boolean;
  x: number;
  y: number;
  dir: number;
  speed: number;
  s: number;
  next: number;
}

function makeAngler(next: number): Angler {
  return { active: false, x: 0, y: 0, dir: 1, speed: 0, s: 0, next };
}

// [0] is the star, [1] and [2] drift behind the plankton, smaller.
const anglers: Angler[] = [makeAngler(8), makeAngler(16), makeAngler(34)];

function updateAnglers(dt: number): void {
  for (let i = 0; i < anglers.length; i++) {
    const a = anglers[i]!;
    if (!a.active) {
      a.next -= dt;
      if (a.next <= 0) {
        a.active = true;
        a.dir = Math.random() < 0.5 ? 1 : -1;
        const small = i > 0;
        a.s = Math.min(W, H) * (small ? 0.05 + 0.035 * Math.random() : 0.15 + 0.04 * Math.random());
        a.y = H * (small ? 0.15 + 0.7 * Math.random() : 0.25 + 0.5 * Math.random());
        a.x = a.dir === 1 ? -a.s * 3 : W + a.s * 3;
        a.speed = small ? 6 + 6 * Math.random() : (W + 600) / (26 + Math.random() * 14);
      }
      continue;
    }
    a.x += a.dir * a.speed * dt;
    if ((a.dir === 1 && a.x > W + a.s * 3) || (a.dir === -1 && a.x < -a.s * 3)) {
      a.active = false;
      a.next = 16 + Math.random() * 26 + i * 10;
    }
  }
}

function drawAngler(a: Angler, t: number, alpha: number, parasite = false): void {
  if (!a.active) return;
  alpha *= quiet; // creatures fade as the ocean goes quiet
  if (alpha <= 0.02) return;
  const s = a.s;
  const x = a.x;
  const y = a.y + Math.sin(t * 0.5 + a.next) * s * 0.1;
  const swing = Math.sin(t * 0.8) * 0.25 + swell * 0.5 * Math.sin(t * 6.3);
  const glow = 0.55 + 0.45 * Math.sin(t * 2.1) + swell * 0.8;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(a.dir, 1);
  ctx.globalAlpha = alpha;

  // Round body, huge open gape, small tail.
  ctx.beginPath();
  ctx.moveTo(1.15 * s, -0.12 * s); // upper jaw tip, hooked
  ctx.bezierCurveTo(1.05 * s, -0.6 * s, 0.6 * s, -0.9 * s, 0.1 * s, -0.85 * s); // crown
  ctx.bezierCurveTo(-0.45 * s, -0.8 * s, -0.8 * s, -0.55 * s, -0.95 * s, -0.25 * s); // back
  ctx.lineTo(-1.35 * s, -0.42 * s); // tail top
  ctx.quadraticCurveTo(-1.2 * s, 0, -1.35 * s, 0.42 * s); // small caudal fin
  ctx.lineTo(-0.95 * s, 0.25 * s);
  ctx.bezierCurveTo(-0.75 * s, 0.58 * s, -0.3 * s, 0.82 * s, 0.2 * s, 0.8 * s); // belly
  ctx.bezierCurveTo(0.6 * s, 0.8 * s, 0.9 * s, 0.76 * s, 1.05 * s, 0.7 * s); // lower jaw tip
  ctx.lineTo(0.35 * s, 0.15 * s); // mouth corner, deep
  ctx.closePath();
  ctx.fillStyle = 'rgba(3,9,14,0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(110,190,210,0.10)';
  ctx.lineWidth = Math.max(1, s * 0.012);
  ctx.stroke();

  // Small sharp teeth in both jaws.
  ctx.fillStyle = 'rgba(200,240,245,0.4)';
  const teeth = (x0: number, y0: number, x1: number, y1: number, up: boolean, n: number): void => {
    for (let k = 0; k < n; k++) {
      const p = (k + 0.5) / n;
      const tx = x0 + (x1 - x0) * p;
      const ty = y0 + (y1 - y0) * p;
      const len = s * (0.08 + 0.06 * Math.sin(p * Math.PI));
      ctx.beginPath();
      ctx.moveTo(tx - s * 0.025, ty);
      ctx.lineTo(tx + s * 0.025, ty);
      ctx.lineTo(tx, ty + (up ? -len : len));
      ctx.closePath();
      ctx.fill();
    }
  };
  teeth(1.08 * s, -0.08 * s, 0.5 * s, 0.12 * s, false, 5); // upper jaw, pointing down
  teeth(0.98 * s, 0.66 * s, 0.45 * s, 0.2 * s, true, 5); // lower jaw, pointing up

  // Eye, faintly lit.
  ctx.beginPath();
  ctx.arc(0.5 * s, -0.32 * s, 0.06 * s, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(150,220,230,0.35)';
  ctx.fill();

  // Parasitic male fused to the flank.
  if (parasite) {
    ctx.beginPath();
    ctx.ellipse(-0.25 * s, -0.15 * s, 0.09 * s, 0.06 * s, 0.3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(1,4,7,1)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(110,190,210,0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Lure: stalk swinging with the bass, bright tip.
  const lx = 1.25 * s + Math.sin(swing) * 0.25 * s;
  const ly = -1.15 * s - Math.cos(swing) * 0.1 * s;
  ctx.beginPath();
  ctx.moveTo(0.25 * s, -0.82 * s);
  ctx.quadraticCurveTo(0.7 * s, -1.35 * s, lx, ly);
  ctx.strokeStyle = 'rgba(140,210,225,0.30)';
  ctx.lineWidth = Math.max(1, s * 0.015);
  ctx.stroke();

  ctx.globalCompositeOperation = 'lighter';
  const gs = s * (0.16 + glow * 0.14);
  ctx.globalAlpha = alpha * Math.min(1, 0.5 + glow * 0.5);
  ctx.drawImage(SPRITES[3]!, lx - gs, ly - gs, gs * 2, gs * 2);
  const gs2 = s * 0.06;
  ctx.globalAlpha = alpha;
  ctx.drawImage(SPRITES[3]!, lx - gs2, ly - gs2, gs2 * 2, gs2 * 2);

  ctx.restore();
}

// ---------------------------------------------------------------- uncanny eyes

const eyes = { next: 9, life: -1, x: 0, y: 0, gap: 0 };

function drawEyes(t: number, dt: number): void {
  if (eyes.life < 0) {
    eyes.next -= dt;
    if (eyes.next <= 0) {
      eyes.life = 0;
      eyes.x = W * (0.12 + 0.76 * Math.random());
      eyes.y = H * (0.15 + 0.7 * Math.random());
      eyes.gap = 14 + Math.random() * 22;
    }
    return;
  }
  eyes.life += dt;
  const life = 5;
  if (eyes.life > life) {
    eyes.life = -1;
    eyes.next = 20 + Math.random() * 30;
    return;
  }
  const env = Math.sin((Math.PI * eyes.life) / life);
  const blink = Math.sin(t * 11) > 0.92 ? 0.1 : 1;
  const a = env * blink * (0.35 + bands.level * 0.5) * quiet;
  if (a <= 0.01) return;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = a;
  const s = 5;
  ctx.drawImage(SPRITES[0]!, eyes.x - eyes.gap / 2 - s, eyes.y - s, s * 2, s * 2);
  ctx.drawImage(SPRITES[0]!, eyes.x + eyes.gap / 2 - s, eyes.y - s, s * 2, s * 2);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

// ---------------------------------------------------------------- passing shadow

const shadow = { next: 24, t: -1, dur: 9, fromTop: true };

function drawShadow(t: number, dt: number): void {
  if (shadow.t < 0) {
    shadow.next -= dt;
    if (shadow.next <= 0) {
      shadow.t = 0;
      shadow.fromTop = Math.random() < 0.6;
      shadow.dur = 7 + Math.random() * 5;
    }
    return;
  }
  shadow.t += dt;
  const p = shadow.t / shadow.dur;
  if (p >= 1) {
    shadow.t = -1;
    shadow.next = 30 + Math.random() * 40;
    return;
  }
  const a = 0.32 * Math.sin(Math.PI * p);
  const r = Math.max(W, H) * 0.9;
  const cx = shadow.fromTop ? W * (0.2 + 0.6 * p) : -r + (W + 2 * r) * p;
  const cy = shadow.fromTop ? -r * 0.35 : H * (0.3 + 0.4 * p);
  const grad = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
  grad.addColorStop(0, `rgba(0,2,4,${a})`);
  grad.addColorStop(1, 'rgba(0,2,4,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Squid arms hang out of the passing mass.
  ctx.strokeStyle = `rgba(0,2,4,${a * 1.4})`;
  ctx.lineCap = 'round';
  for (let k = 0; k < 4; k++) {
    const bx = cx + (k - 1.5) * r * 0.22;
    const by = cy + r * 0.1;
    const len = r * (0.5 + 0.02 * ((k * 37) % 10));
    const sway = Math.sin(t * 1.1 + k * 1.8) * r * 0.12;
    ctx.lineWidth = Math.max(2, r * (0.06 - k * 0.008));
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + sway, by + len * 0.6, bx + sway * 2, by + len);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

// ---------------------------------------------------------------- sea pens

interface Pen {
  x: number;
  h: number;
  ph: number;
}
const pens: Pen[] = [];

function seedPens(): void {
  pens.length = 0;
  const n = Math.round(W / 90);
  for (let i = 0; i < n; i++) {
    pens.push({ x: Math.random() * W, h: H * (0.05 + 0.09 * Math.random()), ph: Math.random() * 6 });
  }
}

function drawPens(t: number): void {
  const lit = 0.08 * quiet + 0.2 * bands.level;
  for (const p of pens) {
    const sway = Math.sin(t * 0.4 + p.ph) * p.h * 0.15;
    ctx.strokeStyle = 'rgba(18,38,46,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x, H + 2);
    ctx.quadraticCurveTo(p.x + sway * 0.4, H - p.h * 0.6, p.x + sway, H - p.h);
    ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 1; k <= 4; k++) {
      const q = k / 5;
      const tw = 0.5 + 0.5 * Math.sin(t * 1.7 + p.ph + k);
      glow(SPRITES[0]!, p.x + sway * q * q, H - p.h * q, 1.2, lit * tw);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------- frame

let vignette: CanvasGradient | null = null;

function makeVignette(): void {
  vignette = ctx.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.3, W / 2, H * 0.45, Math.max(W, H) * 0.85);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,1,3,0.55)');
}

let last = performance.now();
let time = 0;

function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;

  sampleAudio(time, dt);

  // Loud spikes bloom alarm clouds, like disturbed plankton.
  if (bands.level - prevLevel > 0.22 && burstCool <= 0) {
    burstCool = 1.5;
    triggerBurst(W * (0.2 + 0.6 * Math.random()), H * (0.25 + 0.5 * Math.random()));
  }
  prevLevel = bands.level;
  burstCool -= dt;
  const stir = Math.min(1, Math.hypot(pointer.vx, pointer.vy) / 25);
  pointer.vx *= Math.exp(-8 * dt);
  pointer.vy *= Math.exp(-8 * dt);

  // Background: dark water, slightly lighter up top.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#04121c');
  bg.addColorStop(0.6, '#020a12');
  bg.addColorStop(1, '#01050a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  updateAnglers(dt);
  updateFrill(dt);

  updateOrns(time, dt);
  drawSnow(dt);
  drawPens(time);
  drawAngler(anglers[1]!, time, 0.45);
  drawAngler(anglers[2]!, time, 0.35);
  drawFrill(time);
  drawSchool(time, dt);

  ctx.globalCompositeOperation = 'lighter';
  drawParticles(time, dt, stir);
  ctx.globalCompositeOperation = 'source-over';
  drawBursts(dt);

  drawJellies(time, dt);
  drawSiphonophore(time, dt);
  drawComb(time, dt);
  drawAtolla(time, dt);
  drawAngler(anglers[0]!, time, 1, true);
  drawEyes(time, dt);
  drawShadow(time, dt);

  if (vignette !== null) {
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);
  }
  drawOrns(time);

  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- start

const veil = document.querySelector<HTMLDivElement>('#veil');
const wake = document.querySelector<HTMLButtonElement>('#wake');
const hint = document.querySelector<HTMLDivElement>('#hint');

wake?.addEventListener('click', () => {
  void initAudio().then((ok) => {
    veil?.classList.add('gone');
    if (hint !== null) {
      hint.textContent = ok
        ? 'make some noise — sing, clap, shhh'
        : 'microphone unavailable — the deep breathes on its own';
      hint.classList.add('show');
      window.setTimeout(() => hint.classList.remove('show'), 9000);
    }
  });
});

resize();
seedJellies();
window.addEventListener('resize', () => {
  resize();
  seedJellies();
});
requestAnimationFrame(frame);