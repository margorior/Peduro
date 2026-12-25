// La table en 3D : feutre, gobelets de cuir, dés qui roulent. La scène ne connaît
// pas les règles : elle reçoit la « vue » d'un joueur et l'anime.
import * as THREE from 'three';
import { RoundedBoxGeometry } from '../vendor/RoundedBoxGeometry.js';

// Une couleur par joueur : son gobelet et ses dés sont assortis.
export const PALETTE = [
  { c: '#c23a27', pip: '#f6eeda' }, // rouge
  { c: '#e3ad2f', pip: '#17231f' }, // jaune
  { c: '#2a76b3', pip: '#f6eeda' }, // bleu
  { c: '#7d4bab', pip: '#f6eeda' }, // violet
  { c: '#f1e8d2', pip: '#17231f' }, // ivoire
  { c: '#d4558c', pip: '#f6eeda' }, // rose
];

/** Emblème du paco (le 1) : un soleil à huit branches, dessiné pour ce jeu. */
function sunPath(g, x, y, r) {
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8 - Math.PI / 2, rr = i % 2 ? r * 0.5 : r;
    g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
}

const DIE = 0.42;
const R_CUP = 3.9, R_ASIDE = 4.55, R_ROW1 = 2.9, R_ROW2 = 2.3;
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
// Ordre des faces d'une boîte three.js : +x, -x, +y, -y, +z, -z. Les faces opposées font 7.
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
const UP = { 1: [0, 0, 0], 6: [Math.PI, 0, 0], 2: [-Math.PI / 2, 0, 0], 5: [Math.PI / 2, 0, 0], 3: [0, 0, Math.PI / 2], 4: [0, 0, -Math.PI / 2] };

const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const lerp = (a, b, k) => a + (b - a) * k;

function faceTexture(value, { c, pip }, dim) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = c;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = pip;
  if (value === 1) { sunPath(g, 64, 64, 40); g.fill(); g.beginPath(); g.arc(64, 64, 9, 0, Math.PI * 2); g.fillStyle = c; g.fill(); }
  else for (const i of PIPS[value]) { g.beginPath(); g.arc(30 + (i % 3) * 34, 30 + Math.floor(i / 3) * 34, 12, 0, Math.PI * 2); g.fill(); }
  if (dim) { g.fillStyle = 'rgba(10, 30, 24, .62)'; g.fillRect(0, 0, 128, 128); } // dé qui ne compte pas
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function feltTexture() {
  const S = 1024, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(S / 2, S / 2, 40, S / 2, S / 2, S / 2);
  grad.addColorStop(0, '#1d7a5d'); grad.addColorStop(0.7, '#14604a'); grad.addColorStop(1, '#0d4535');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 26000; i++) { // grain du feutre
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.05)';
    g.fillRect(Math.random() * S, Math.random() * S, 2, 2);
  }
  g.strokeStyle = 'rgba(240,191,76,.55)'; g.lineWidth = 5;
  g.beginPath(); g.arc(S / 2, S / 2, S * 0.155, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(240,191,76,.3)'; g.lineWidth = 2;
  g.beginPath(); g.arc(S / 2, S / 2, S * 0.47, 0, Math.PI * 2); g.stroke();
  g.fillStyle = 'rgba(240,191,76,.6)'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '400 54px "Alfa Slab One", Rockwell, Georgia, serif';
  g.fillText('PEDURO', S / 2, S / 2 + 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function createScene(canvas, { onEvent = () => {}, reduced = false, topReserve = () => 0 } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch { return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);

  scene.add(new THREE.HemisphereLight(0xfff2d8, 0x0b2a20, 1.1));
  const sun = new THREE.DirectionalLight(0xffe2b0, 2.4);
  sun.position.set(4, 12, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 30 });
  sun.shadow.bias = -0.0004;
  sun.shadow.radius = 4;
  scene.add(sun);

  // --- La table ---
  const felt = new THREE.Mesh(new THREE.CircleGeometry(5.3, 72), new THREE.MeshStandardMaterial({ map: feltTexture(), roughness: 0.95 }));
  felt.rotation.x = -Math.PI / 2; felt.receiveShadow = true;
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a3420, roughness: 0.45, metalness: 0.05 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(5.45, 0.24, 18, 96), wood);
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.02; rim.castShadow = true; rim.receiveShadow = true;
  const side = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.1, 0.7, 72, 1, true), wood);
  side.position.y = -0.36;
  const shade = new THREE.Mesh(new THREE.CircleGeometry(7.6, 48), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22 }));
  shade.rotation.x = -Math.PI / 2; shade.position.y = -0.75;
  scene.add(felt, rim, side, shade);

  // --- Matériaux partagés ---
  const dieGeo = new RoundedBoxGeometry(DIE, DIE, DIE, 4, 0.07);
  const mats = (color, dim) => FACE_VALUES.map((v) => new THREE.MeshStandardMaterial({ map: faceTexture(v, color, dim), roughness: 0.3 }));
  const dieMats = PALETTE.map((color) => mats(color, false)), dimMats = PALETTE.map((color) => mats(color, true));
  const cupGeo = new THREE.LatheGeometry([[0.001, 0.98], [0.4, 0.98], [0.47, 0.92], [0.62, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 40);
  const bandGeo = new THREE.TorusGeometry(0.615, 0.04, 10, 40);
  const band2Geo = new THREE.TorusGeometry(0.515, 0.025, 8, 40);
  const hitGeo = new THREE.RingGeometry(0.33, 0.42, 32);
  const hitMat = new THREE.MeshBasicMaterial({ color: 0xf0bf4c, transparent: true, opacity: 0.95 });

  const turnRing = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.92, 48), new THREE.MeshBasicMaterial({ color: 0xf0bf4c, transparent: true, opacity: 0.9 }));
  turnRing.rotation.x = -Math.PI / 2; turnRing.position.y = 0.012; turnRing.visible = false;
  scene.add(turnRing);
  const turnTarget = new THREE.Vector3();

  function makeCup(color) {
    const g = new THREE.Group();
    const leather = new THREE.MeshStandardMaterial({ color, roughness: 0.55, side: THREE.DoubleSide });
    const dark = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.45), roughness: 0.6 });
    const body = new THREE.Mesh(cupGeo, leather);
    body.castShadow = true;
    const b1 = new THREE.Mesh(bandGeo, dark); b1.rotation.x = Math.PI / 2; b1.position.y = 0.04; b1.castShadow = true;
    const b2 = new THREE.Mesh(band2Geo, dark); b2.rotation.x = Math.PI / 2; b2.position.y = 0.62;
    g.add(body, b1, b2);
    return g;
  }

  // --- Animations ---
  let anims = [];
  let clock = 0;
  function tween({ delay = 0, dur, fn, end }) {
    if (reduced) { fn(1); if (end) end(); return; }
    anims.push({ start: clock + delay, dur, fn, end });
  }
  const after = (delay, end) => tween({ delay, dur: 0.001, fn: () => {}, end });
  function finishAll() {
    // Les fins d'animation peuvent en lancer d'autres : on vide jusqu'au bout.
    for (let guard = 0; anims.length && guard < 20; guard++) {
      const list = anims; anims = [];
      for (const a of list) { a.fn(1); if (a.end) a.end(); }
    }
  }

  // --- Places ---
  let seats = [];
  let layoutKey = '', rollKey = null, revealKey = null;
  const labels = new Map();
  const at = (angle, r, y = 0) => new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);

  function diceSpots(seat, n) {
    const tx = -Math.sin(seat.angle), tz = Math.cos(seat.angle);
    const first = Math.min(n, 3), rows = [[R_ROW1, first], [R_ROW2, n - first]];
    const out = [];
    for (const [r, count] of rows) for (let i = 0; i < count; i++) {
      const off = (i - (count - 1) / 2) * 0.62;
      const p = at(seat.angle, r + (Math.random() - 0.5) * 0.12, DIE / 2);
      p.x += tx * off; p.z += tz * off;
      out.push(p);
    }
    return out;
  }

  function clearDice(seat) {
    for (const d of seat.dice) { scene.remove(d); if (d.userData.ring) scene.remove(d.userData.ring); }
    seat.dice = [];
  }
  function cupHome(seat) {
    seat.cup.position.copy(at(seat.angle, R_CUP));
    seat.cup.rotation.set(0, 0, 0);
    seat.aside = false;
  }

  function rebuild(view) {
    finishAll();
    for (const s of seats) { clearDice(s); scene.remove(s.cup); }
    const n = view.players.length;
    const mine = Math.max(0, view.players.findIndex((p) => p.id === view.you));
    seats = view.players.map((p, k) => {
      const seat = { id: p.id, angle: Math.PI / 2 + (2 * Math.PI * (k - mine)) / n, color: k % PALETTE.length, cup: makeCup(PALETTE[k % PALETTE.length].c), dice: [], aside: false };
      cupHome(seat);
      scene.add(seat.cup);
      return seat;
    });
    rollKey = revealKey = null;
  }

  function shake(seat, delay, dur) {
    const home = at(seat.angle, R_CUP);
    const ph = Math.random() * 6;
    tween({
      delay, dur,
      fn: (k) => {
        const amp = Math.sin(Math.min(1, k * 1.15) * Math.PI); // monte puis retombe
        const t = k * dur * 34 + ph;
        seat.cup.position.set(home.x + Math.sin(t) * 0.12 * amp, 0.55 * amp + Math.abs(Math.sin(t * 0.9)) * 0.12 * amp, home.z + Math.cos(t * 1.3) * 0.12 * amp);
        seat.cup.rotation.set(Math.sin(t * 1.1) * 0.28 * amp, 0, Math.cos(t * 0.8) * 0.28 * amp);
      },
      end: () => cupHome(seat),
    });
  }

  /** Le gobelet se soulève et se range sur le côté, les dés roulent vers le centre. */
  function spill(seat, values, delay) {
    clearDice(seat);
    const home = at(seat.angle, R_CUP);
    const tx = -Math.sin(seat.angle), tz = Math.cos(seat.angle);
    const away = at(seat.angle, R_ASIDE); away.x += tx * 1.05; away.z += tz * 1.05;
    if (!seat.aside) {
      seat.aside = true;
      tween({
        delay, dur: 0.75,
        fn: (k) => {
          const e = easeInOut(k);
          seat.cup.position.set(lerp(home.x, away.x, e), Math.sin(k * Math.PI) * 1.25, lerp(home.z, away.z, e));
          const tilt = Math.sin(k * Math.PI) * 0.7;
          seat.cup.rotation.set(-tz * tilt, 0, tx * tilt);
        },
      });
    }
    const spots = diceSpots(seat, values.length);
    values.forEach((v, i) => {
      const die = new THREE.Mesh(dieGeo, dieMats[seat.color]);
      die.castShadow = true; die.visible = false;
      die.userData.value = v;
      const [ex, ey, ez] = UP[v];
      const rest = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2)
        .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(ex, ey, ez)));
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.3, Math.random() - 0.5).normalize();
      const turns = (3 + Math.random() * 2) * Math.PI * 2;
      const from = home.clone().setY(DIE / 2), to = spots[i], spin = new THREE.Quaternion();
      scene.add(die); seat.dice.push(die);
      tween({
        delay: delay + 0.22 + i * 0.05, dur: 0.95,
        fn: (k) => {
          const e = easeOut(k);
          die.visible = true;
          die.position.lerpVectors(from, to, e);
          die.position.y = DIE / 2 + Math.abs(Math.sin(k * Math.PI * 2.5)) * 0.45 * (1 - k);
          spin.setFromAxisAngle(axis, (1 - e) * turns);
          die.quaternion.copy(rest).multiply(spin);
        },
      });
    });
  }

  function startRoll(view) {
    finishAll();
    for (const s of seats) { clearDice(s); cupHome(s); }
    const me = view.players.find((p) => p.id === view.you);
    const playing = seats.filter((s) => view.players.find((p) => p.id === s.id).count > 0);
    onEvent('rattle');
    playing.forEach((s) => shake(s, Math.random() * 0.12, 0.95));
    after(1.1, () => {
      onEvent('thump');
      const mine = seats.find((s) => s.id === view.you);
      if (mine && me && me.dice && me.dice.length) { spill(mine, me.dice, 0.15); onEvent('spill', me.dice.length); }
    });
  }

  function startReveal(view) {
    finishAll();
    const r = view.result;
    const hands = view.players.filter((p) => p.dice && p.dice.length);
    if (!hands.length) { onEvent('counted', 0); return; }
    let delay = 0, total = 0;
    for (const p of hands) {
      const seat = seats.find((s) => s.id === p.id);
      if (!seat) continue;
      total += p.dice.length;
      const same = seat.dice.length === p.dice.length && seat.dice.every((d, i) => d.userData.value === p.dice[i]);
      if (!same) { spill(seat, p.dice, delay); delay += 0.14; }
    }
    if (delay > 0) onEvent('spill', total);
    const isHit = (v) => v === r.bid.f || (v === 1 && !view.palifico);
    // Compte : les dés qui valent l'annonce sautent un à un, les autres s'éteignent.
    after(delay + 1.35, () => {
      let n = 0, t = 0;
      for (const seat of seats) for (const die of seat.dice) {
        if (!isHit(die.userData.value)) { die.material = dimMats[seat.color]; continue; }
        const index = ++n, base = die.position.y;
        tween({
          delay: t, dur: 0.3,
          fn: (k) => { die.position.y = base + Math.sin(k * Math.PI) * 0.5; },
        });
        after(t, () => {
          const ring = new THREE.Mesh(hitGeo, hitMat);
          ring.rotation.x = -Math.PI / 2; ring.position.set(die.position.x, 0.011, die.position.z);
          scene.add(ring); die.userData.ring = ring;
          onEvent('count', index);
        });
        t += 0.17;
      }
      after(t + 0.35, () => onEvent('counted', n));
    });
  }

  function sync(view) {
    const key = `${view.players.map((p) => p.id).join(',')}|${view.you}`;
    if (key !== layoutKey) { layoutKey = key; rebuild(view); }
    const reveal = view.phase === 'reveal' && view.result;
    for (const s of seats) {
      const p = view.players.find((x) => x.id === s.id);
      s.cup.visible = p.count > 0 || (reveal && p.dice && p.dice.length > 0);
    }
    if (view.phase === 'bidding') {
      const me = view.players.find((p) => p.id === view.you);
      const k = `${view.round}:${me && me.dice ? me.dice.join('') : ''}:${view.players.map((p) => p.count).join('')}`;
      if (k !== rollKey) { rollKey = k; revealKey = null; startRoll(view); }
    } else if (reveal) {
      const k = `${view.round}:${view.result.type}`;
      if (k !== revealKey) { revealKey = k; startReveal(view); }
    }
    const turnSeat = seats.find((s) => s.id === view.turn);
    turnRing.visible = !!turnSeat;
    if (turnSeat) turnTarget.copy(at(turnSeat.angle, R_CUP, 0.012));
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.aspect = aspect;
    // En portrait, la caméra recule pour garder toute la table à l'écran.
    const s = Math.min(2.6, Math.max(1, 1.28 / aspect));
    camera.position.set(0, 10.4 * s, 12.6 * s);
    camera.lookAt(0, 0, -0.9); // viser au-delà du centre laisse de la place à l'annonce en haut
    camera.updateProjectionMatrix();
  }

  const v3 = new THREE.Vector3();
  function placeLabels() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    for (const s of seats) {
      const el = labels.get(s.id);
      if (!el) continue;
      v3.copy(at(s.angle, 5.0, 1.5)).project(camera);
      // Garder l'étiquette entière à l'écran.
      const half = el.offsetWidth / 2 + 6, tall = el.offsetHeight + 6;
      const x = Math.min(w - half, Math.max(half, (v3.x + 1) / 2 * w));
      const y = Math.min(h - 6, Math.max(tall + topReserve(), (1 - v3.y) / 2 * h));
      el.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }

  let active = false, last = 0, raf = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now; clock += dt;
    for (const a of anims) {
      if (clock < a.start) continue;
      const k = Math.min(1, (clock - a.start) / a.dur);
      a.fn(k);
      if (k >= 1) { a.done = true; if (a.end) a.end(); }
    }
    anims = anims.filter((a) => !a.done);
    if (turnRing.visible) {
      turnRing.position.lerp(turnTarget, Math.min(1, dt * 7));
      turnRing.scale.setScalar(1 + Math.sin(clock * 4) * 0.05);
    }
    placeLabels();
    renderer.render(scene, camera);
  }

  return {
    sync,
    resize,
    /** `map` : id du joueur → élément HTML à accrocher au-dessus de sa place. */
    setLabels(map) { labels.clear(); for (const [id, el] of map) labels.set(id, el); placeLabels(); },
    setActive(on) {
      if (on === active) return;
      active = on;
      if (on) { resize(); last = performance.now(); raf = requestAnimationFrame(frame); } else cancelAnimationFrame(raf);
    },
  };
}
