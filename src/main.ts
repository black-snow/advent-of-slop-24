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
  makeVignette();
}

// ---------------------------------------------------------------- audio bands

const bands = { low: 0, mid: 0, high: 0, level: 0 };
let swell = 0; // slow bass swell: fast attack, long release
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
const SPRITES = [makeSprite(120, 255, 220), makeSprite(90, 190, 255), makeSprite(255, 120, 200), makeSprite(255, 200, 110)];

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
let pcount = 0;

function seedParticles(): void {
  pcount = Math.min(MAX_P, Math.round((W * H) / 1100));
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
  }
}

function drawParticles(t: number, dt: number): void {
  const glow = 0.28 + bands.level * 1.15 + swell * 0.85;
  const sparkle = bands.high * 0.05;
  for (let i = 0; i < pcount; i++) {
    let x = (px[i] ?? 0) + (pvx[i] ?? 0) * dt;
    let y = (py[i] ?? 0) + (pvy[i] ?? 0) * dt;
    if (x < -20) x += W + 40;
    else if (x > W + 20) x -= W + 40;
    if (y < -20) y += H + 40;
    else if (y > H + 20) y -= H + 40;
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

    const size = (psize[i] ?? 1) * (1.6 + b * 3.2);
    ctx.globalAlpha = Math.min(1, b);
    ctx.drawImage(SPRITES[psprite[i] ?? 0]!, x - size, y - size, size * 2, size * 2);
  }
  ctx.globalAlpha = 1;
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
    if (j.age > j.life) {
      j.alive = false;
      j.wait = 5 + Math.random() * 22;
      continue;
    }
    j.fade = Math.min(1, j.fade + dt / 3);
    j.phase += dt * (0.7 + bands.mid * 2.6);
    j.y -= dt * (4 + bands.mid * 10);
    j.x += Math.sin(t * 0.13 + j.phase) * 3 * dt;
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
    const grad = ctx.createRadialGradient(j.x, j.y - rh * 0.5, rh * 0.05, j.x, j.y, rw * 1.5);
    grad.addColorStop(0, `rgba(${c},${(0.06 + 0.5 * energy) * a})`);
    grad.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = `rgba(${c},${(0.06 + 0.3 * energy) * a})`;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Tentacles.
    ctx.strokeStyle = `rgba(${c},${(0.05 + 0.18 * energy) * a})`;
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

// ---------------------------------------------------------------- anglerfish

const fish = { active: false, x: 0, y: 0, dir: 1, speed: 0, next: 10 };

function updateFish(t: number, dt: number): void {
  if (!fish.active) {
    fish.next -= dt;
    if (fish.next <= 0) {
      fish.active = true;
      fish.dir = Math.random() < 0.5 ? 1 : -1;
      fish.y = H * (0.25 + 0.5 * Math.random());
      fish.x = fish.dir === 1 ? -200 : W + 200;
      fish.speed = (W + 400) / (26 + Math.random() * 14);
    }
    return;
  }
  fish.x += fish.dir * fish.speed * dt;
  if ((fish.dir === 1 && fish.x > W + 220) || (fish.dir === -1 && fish.x < -220)) {
    fish.active = false;
    fish.next = 18 + Math.random() * 24;
  }
  void t;
}

function drawFish(t: number): void {
  if (!fish.active) return;
  const s = Math.min(W, H) * 0.16;
  const x = fish.x;
  const y = fish.y + Math.sin(t * 0.5) * 6;
  const d = fish.dir;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(d, 1);

  // Body: big head, tapering tail.
  ctx.beginPath();
  ctx.moveTo(s * 1.1, 0);
  ctx.bezierCurveTo(s * 1.0, -s * 0.75, s * 0.1, -s * 0.95, -s * 0.5, -s * 0.45);
  ctx.bezierCurveTo(-s * 1.1, -s * 0.15, -s * 1.5, -s * 0.35, -s * 1.8, -s * 0.55);
  ctx.lineTo(-s * 1.6, 0);
  ctx.lineTo(-s * 1.8, s * 0.5);
  ctx.bezierCurveTo(-s * 1.4, s * 0.3, -s * 1.0, s * 0.5, -s * 0.4, s * 0.6);
  ctx.bezierCurveTo(s * 0.1, s * 0.85, s * 0.9, s * 0.6, s * 1.1, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(3,10,16,0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(110,190,210,0.10)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Mouth with teeth.
  ctx.beginPath();
  ctx.moveTo(s * 1.08, s * 0.05);
  ctx.quadraticCurveTo(s * 0.5, s * 0.42, s * 0.05, s * 0.38);
  ctx.strokeStyle = 'rgba(140,220,235,0.22)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = 'rgba(190,235,240,0.35)';
  for (let k = 0; k < 6; k++) {
    const tx = s * (0.95 - k * 0.17);
    const ty = s * (0.14 + k * 0.045);
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - s * 0.05, ty + s * 0.14);
    ctx.lineTo(tx + s * 0.05, ty + s * 0.02);
    ctx.closePath();
    ctx.fill();
  }

  // Eye, faintly lit.
  ctx.beginPath();
  ctx.arc(s * 0.55, -s * 0.28, s * 0.07, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(150,220,230,0.35)';
  ctx.fill();

  // Lure: stalk swinging with the bass, bright tip.
  const swing = Math.sin(t * 0.8) * 0.25 + swell * 0.5 * Math.sin(t * 6.3);
  const lx = s * (1.15 + Math.sin(swing) * 0.25);
  const ly = -s * (1.15 + Math.cos(swing) * 0.15);
  ctx.beginPath();
  ctx.moveTo(s * 0.45, -s * 0.75);
  ctx.quadraticCurveTo(s * 0.9, -s * 1.35, lx, ly);
  ctx.strokeStyle = 'rgba(140,210,225,0.30)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const glow = 0.55 + 0.45 * Math.sin(t * 2.1) + swell * 0.8;
  ctx.globalCompositeOperation = 'lighter';
  const gs = s * (0.16 + glow * 0.14);
  ctx.globalAlpha = Math.min(1, 0.5 + glow * 0.5);
  ctx.drawImage(SPRITES[3]!, lx - gs, ly - gs, gs * 2, gs * 2);
  const gs2 = s * 0.06;
  ctx.globalAlpha = 1;
  ctx.drawImage(SPRITES[3]!, lx - gs2, ly - gs2, gs2 * 2, gs2 * 2);
  ctx.globalCompositeOperation = 'source-over';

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
  const a = env * blink * (0.35 + bands.level * 0.5);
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
  void t;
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

  // Background: dark water, slightly lighter up top.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#04121c');
  bg.addColorStop(0.6, '#020a12');
  bg.addColorStop(1, '#01050a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  drawSnow(dt);

  ctx.globalCompositeOperation = 'lighter';
  drawParticles(time, dt);
  ctx.globalCompositeOperation = 'source-over';

  drawJellies(time, dt);
  updateFish(time, dt);
  drawFish(time);
  drawEyes(time, dt);
  drawShadow(time, dt);

  if (vignette !== null) {
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);
  }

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