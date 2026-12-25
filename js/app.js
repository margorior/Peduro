// Interface : accueil, salon, et le tableau de bord posé sur la table 3D.
import { hostRoom, joinRoom, newCode, newToken, store } from './net.js';
import { createScene, PALETTE } from './scene.js';
import { sfx, unlock, isMuted, setMuted } from './sound.js';

const $ = (id) => document.getElementById(id);
const app = $('app'), stage = $('stage'), tools = $('bar-tools'), netstatus = $('netstatus');
const hudTop = $('hud-top'), hudBottom = $('hud-bottom'), labelsBox = $('labels'), logBox = $('log');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

let salle = (new URLSearchParams(location.search).get('salle') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
let room = null; // connexion à la salle (hôte ou invité)
let state = null; // dernière vue reçue
let notice = '';
let selQ = 1, selF = 2, turnKey = '';
let revealKey = '', counted = false, countN = 0, countTimer = 0;
let logOpen = false;

/** Petit constructeur de DOM : tout texte passe par textContent. */
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}

const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const TURN = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
function pips(el, v) {
  if (v === 1) el.classList.add('paco');
  for (let i = 0; i < 9; i++) if (PIPS[v].includes(i)) el.append(h('span', { class: 'pip', style: `grid-area:${Math.floor(i / 3) + 1}/${(i % 3) + 1}` }));
  return el;
}
/** Dé à plat. `color` (entrée de PALETTE) le teinte aux couleurs d'un joueur. */
const flat = (v, size, extra, color) => pips(h('span', {
  class: `d2 ${size || ''} ${extra || ''} ${color ? 'tint' : ''}`, role: 'img', 'aria-label': v === 1 ? 'paco' : String(v),
  style: color && `--tint:${color.c};--tint-pip:${color.pip}`,
}), v);
const colorOf = (id) => PALETTE[Math.max(0, state.players.findIndex((p) => p.id === id)) % PALETTE.length];
/** Dé en CSS 3D, pour la page d'accueil. */
function cssCube(v, i) {
  const [rx, ry] = TURN[v];
  const c = h('div', { class: 'cube' });
  for (let f = 1; f <= 6; f++) c.append(pips(h('div', { class: `f f${f}` }), f));
  return h('div', { class: 'die3 roll', style: `--rx:${rx}deg;--ry:${ry}deg;--d:${(i * 0.09).toFixed(2)}s` }, c);
}

const nameOf = (p) => (p ? `${p.prenom} ${p.nom}` : 'Un joueur');
const player = (id) => state.players.find((p) => p.id === id);
const bidLabel = (b, size) => [h('span', {}, `${b.q} ×`), flat(b.f, size)];
const link = () => `${location.origin}${location.pathname}?salle=${salle}`;

function toast(msg) {
  let t = document.querySelector('.toast');
  if (!t) { t = h('div', { class: 'toast', role: 'alert' }); document.body.append(t); }
  t.textContent = msg;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.textContent = ''; }, 4500);
}
function setStatus(s) {
  netstatus.hidden = s === 'ok';
  netstatus.textContent = s === 'ok' ? '' : (room && room.host ? 'Connexion au service de mise en relation perdue, nouvelle tentative…' : 'Connexion à l’hôte perdue, nouvelle tentative…');
}
const act = (type, extra) => room && room.act(type, extra);

// ---------- Table 3D ----------
const scene = createScene($('table'), { reduced, onEvent, topReserve: () => hudTop.offsetHeight - 6 });
addEventListener('resize', () => scene && scene.resize());

function onEvent(name, n) {
  if (name === 'rattle') sfx.rattle();
  else if (name === 'thump') sfx.thump();
  else if (name === 'spill') sfx.spill(n);
  else if (name === 'count') { countN = n; sfx.tick(n); paintCount(); }
  else if (name === 'counted') finishCount();
}
function paintCount() {
  const el = document.querySelector('.counting strong');
  if (el) el.textContent = String(countN);
}
function finishCount() {
  if (counted) return;
  counted = true;
  clearTimeout(countTimer);
  const r = state && state.result;
  if (r && r.type !== 'forfait') (r.delta > 0 ? sfx.gain : sfx.lose)();
  if (state && state.winner != null) setTimeout(() => sfx.win(), 500);
  queueMicrotask(render); // un événement peut arriver en plein rendu
}

// ---------- Connexion ----------
function onState(view) {
  const prev = state;
  state = view;
  if (view.phase === 'bidding' && view.bid && (!prev || !prev.bid || prev.bid.q !== view.bid.q || prev.bid.f !== view.bid.f || prev.round !== view.round)) sfx.bid();
  if (view.turn === view.you && (!prev || prev.turn !== view.you)) sfx.turn();
  if (view.phase === 'reveal') {
    const key = `${view.round}:${view.result.type}`;
    if (key !== revealKey) {
      revealKey = key; counted = false; countN = 0;
      if (view.result.type === 'dudo') sfx.dudo(); else if (view.result.type === 'calza') sfx.calza();
      clearTimeout(countTimer);
      if (!scene) queueMicrotask(finishCount); else countTimer = setTimeout(finishCount, 12000); // filet de sécurité
    }
  } else { revealKey = ''; }
  render();
}

function leaveLocal(msg) {
  if (room) room.close();
  room = null; state = null; notice = msg || '';
  store.del(`peduro:${salle}`);
  setStatus('ok');
  render();
}

function openAsHost(prenom, nom, saved, attempt = 0) {
  if (!saved) salle = newCode();
  const code = salle;
  room = hostRoom({
    code, prenom, nom, saved, onState, onStatus: setStatus, onError: toast,
    onFatal: (msg) => {
      if (msg === 'code-pris' && attempt < 5) { room.close(); openAsHost(prenom, nom, null, attempt + 1); return; }
      leaveLocal(msg === 'code-pris' ? 'Impossible de créer une salle pour le moment.' : msg);
    },
  });
  store.set(`peduro:${code}`, { host: true });
  history.replaceState(null, '', `?salle=${code}`);
  renderWait('Ouverture de la salle…');
}

function openAsGuest(prenom, nom, token) {
  store.set(`peduro:${salle}`, { token });
  history.replaceState(null, '', `?salle=${salle}`);
  room = joinRoom({ code: salle, prenom, nom, token, onState, onStatus: setStatus, onError: toast, onBye: leaveLocal });
  renderWait(`Connexion à la salle ${salle}…`);
}

function renderWait(text) {
  stage.hidden = true; app.hidden = false;
  if (scene) scene.setActive(false);
  tools.replaceChildren();
  app.replaceChildren(h('section', { class: 'lobby' }, h('h1', {}, text), h('p', { class: 'hint' }, 'Cela prend quelques secondes.'),
    h('button', { type: 'button', class: 'ghost', onclick: () => leaveLocal('') }, 'Annuler')));
}

// ---------- Accueil ----------
function renderHome() {
  stage.hidden = true; app.hidden = false;
  if (scene) scene.setActive(false);
  tools.replaceChildren();
  const saved = store.get('peduro:nom') || {};
  const err = h('p', { class: 'error', role: 'alert' }, notice);
  notice = '';
  const prenom = h('input', { id: 'f-prenom', maxLength: 24, autocomplete: 'given-name', required: true, value: saved.prenom || '' });
  const nom = h('input', { id: 'f-nom', maxLength: 24, autocomplete: 'family-name', required: true, value: saved.nom || '' });
  const code = h('input', { id: 'f-code', maxLength: 4, placeholder: 'ABCD', autocomplete: 'off', value: salle });

  function go(target) {
    err.textContent = '';
    const pr = prenom.value.trim(), no = nom.value.trim();
    if (!pr || !no) { err.textContent = 'Indiquez votre prénom et votre nom.'; return; }
    if (target === 'join') {
      const c = code.value.toUpperCase().replace(/[^A-Z]/g, '');
      if (c.length !== 4) { err.textContent = 'Le code de salle fait 4 lettres.'; return; }
      salle = c;
    }
    store.set('peduro:nom', { prenom: pr, nom: no });
    if (target === 'join') openAsGuest(pr, no, newToken()); else openAsHost(pr, no, null);
  }

  const form = h('form', { class: 'card form', onsubmit: (e) => { e.preventDefault(); go(salle ? 'join' : 'create'); } },
    h('h2', {}, salle ? `Rejoindre la salle ${salle}` : 'À table'),
    h('div', { class: 'row' }, h('label', {}, 'Prénom', prenom), h('label', {}, 'Nom', nom)),
    err,
    salle
      ? [h('div', { hidden: true }, code), h('button', { class: 'primary' }, 'Rejoindre la partie'),
        h('button', { type: 'button', class: 'ghost', onclick: () => { salle = ''; history.replaceState(null, '', location.pathname); renderHome(); } }, 'Créer plutôt une nouvelle salle')]
      : [h('button', { class: 'primary', type: 'button', onclick: () => go('create') }, 'Créer une salle'),
        h('div', { class: 'or' }, 'ou'),
        h('div', { class: 'joinrow' }, h('label', {}, 'Code de salle', code), h('button', { type: 'button', onclick: () => go('join') }, 'Rejoindre'))],
  );

  app.replaceChildren(h('section', { class: 'home' },
    h('div', {},
      h('h1', {}, 'Bluffez. Doutez. ', h('span', {}, 'Dudo !')),
      h('p', { class: 'lede' }, 'Le jeu de dés menteurs, en ligne, de 2 à 6 joueurs, autour d’une table en 3D. Créez une salle, envoyez le lien à vos amis, et que le meilleur menteur gagne.'),
      h('div', { class: 'demo', 'aria-hidden': 'true' }, [1, 5, 3, 6, 2].map((v, i) => cssCube(v, i))),
    ),
    form,
  ));
}

// ---------- Barre ----------
function copy(text, btn) {
  const done = () => { const t = btn.textContent; btn.textContent = 'Lien copié'; setTimeout(() => { btn.textContent = t; }, 1500); };
  navigator.clipboard.writeText(text).then(done, () => toast(text));
}
function quit() {
  if (room && room.host) leaveLocal('Vous avez fermé la salle.');
  else { act('leave'); setTimeout(() => { if (room) leaveLocal('Vous avez quitté la salle.'); }, 600); }
}
function renderTools() {
  tools.replaceChildren(
    h('span', {}, 'Salle ', h('span', { class: 'code' }, salle)),
    h('button', { type: 'button', class: 'ghost', onclick: (e) => copy(link(), e.currentTarget) }, 'Copier le lien'),
    state.phase !== 'lobby' && h('button', { type: 'button', class: 'ghost', 'aria-expanded': String(logOpen), onclick: () => { logOpen = !logOpen; render(); } }, 'Journal'),
    h('button', { type: 'button', class: 'ghost', onclick: quit }, room.host ? 'Fermer la salle' : 'Quitter'),
  );
}

// ---------- Salon ----------
function renderLobby() {
  const isHost = state.you === state.hostId;
  const n = state.players.length;
  return h('section', { class: 'lobby' },
    h('h1', {}, `Salle ${salle}`),
    h('div', { class: 'card form' },
      h('label', { for: 'f-link' }, 'Envoyez ce lien aux autres joueurs'),
      h('div', { class: 'invite' },
        h('input', { id: 'f-link', readOnly: true, value: link(), onfocus: (e) => e.target.select() }),
        h('button', { type: 'button', onclick: (e) => copy(link(), e.currentTarget) }, 'Copier')),
    ),
    h('ol', { class: 'plist' }, state.players.map((p, i) => h('li', {},
      h('span', { class: 'dot', style: `background:${PALETTE[i % PALETTE.length].c}` }),
      h('span', { class: 'grow' }, nameOf(p)),
      p.id === state.you && h('span', { class: 'tag you' }, 'vous'),
      p.id === state.hostId && h('span', { class: 'tag' }, 'hôte'),
      !p.connected && h('span', { class: 'tag off' }, 'hors ligne'),
      isHost && p.id !== state.you && h('button', { type: 'button', class: 'ghost small', onclick: () => act('kick', { target: p.id }) }, 'Retirer'),
    ))),
    isHost
      ? [h('button', { type: 'button', class: 'primary', disabled: n < 2, onclick: () => act('start') }, n < 2 ? 'En attente d’un deuxième joueur…' : `Lancer la partie à ${n}`),
        h('p', { class: 'hint' }, 'Vous êtes l’hôte : gardez cet onglet ouvert pendant toute la partie.')]
      : h('p', { class: 'hint' }, `${nameOf(player(state.hostId))} lancera la partie. ${n} joueur${n > 1 ? 's' : ''} sur 6.`),
  );
}

// ---------- Partie ----------
function seatLabel(p, i) {
  const out = p.count === 0;
  return h('div', { class: `seat ${state.turn === p.id ? 'turn' : ''} ${out ? 'out' : ''}` },
    h('div', { class: 'name' }, h('span', { class: 'dot', style: `background:${PALETTE[i % PALETTE.length].c}` }), nameOf(p), p.id === state.you && ' (vous)'),
    h('div', { class: 'meta' },
      out ? h('span', { class: 'tag' }, 'éliminé') : h('span', { class: 'backs', role: 'img', 'aria-label': `${p.count} dés` }, Array.from({ length: p.count }, () => h('i'))),
      p.lastBid && state.phase === 'bidding' && h('span', { class: 'last' }, bidLabel(p.lastBid, 'sm')),
      !p.connected && h('span', { class: 'tag off' }, 'hors ligne'),
      !p.connected && p.id !== state.you && h('button', { type: 'button', class: 'ghost small', onclick: () => act('kick', { target: p.id }) }, 'Exclure'),
    ),
  );
}

function controls() {
  const min = state.minQ;
  const key = `${state.round}:${state.bid ? `${state.bid.q}-${state.bid.f}` : 'open'}`;
  if (key !== turnKey) { // nouveau tour : repartir de la plus petite surenchère
    turnKey = key;
    if (min[selF] == null) selF = [2, 3, 4, 5, 6, 1].find((f) => min[f] != null) || 1;
    selQ = min[selF] || 1;
  }
  if (min[selF] != null && selQ < min[selF]) selQ = min[selF];
  const none = Object.values(min).every((v) => v == null);
  return h('div', { class: 'controls' },
    !none && h('div', { class: 'pick' },
      h('div', { class: 'stepper' },
        h('button', { type: 'button', 'aria-label': 'Moins de dés', disabled: selQ <= (min[selF] || 1), onclick: () => { selQ--; render(); } }, '−'),
        h('output', { 'aria-live': 'polite' }, String(selQ)),
        h('button', { type: 'button', 'aria-label': 'Plus de dés', disabled: selQ >= state.total, onclick: () => { selQ++; render(); } }, '+')),
      h('span', {}, '×'),
      h('div', { class: 'faces' }, [1, 2, 3, 4, 5, 6].map((f) => h('button', {
        type: 'button', 'aria-pressed': String(selF === f), 'aria-label': f === 1 ? 'Paco' : `Valeur ${f}`, disabled: min[f] == null,
        onclick: () => { const toOrFromPaco = (f === 1) !== (selF === 1); selF = f; selQ = toOrFromPaco ? min[f] : Math.max(min[f], selQ); render(); },
      }, flat(f)))),
    ),
    h('div', { class: 'acts' },
      !none && h('button', { type: 'button', class: 'primary', onclick: () => act('bid', { q: selQ, f: selF }) }, `Annoncer ${selQ} × ${selF === 1 ? 'paco' : selF}`),
      state.bid && h('button', { type: 'button', class: 'danger', onclick: () => act('dudo') }, 'Dudo !'),
      state.calza && h('button', { type: 'button', onclick: () => act('calza') }, 'Calza !'),
    ),
  );
}

function renderBidding() {
  const me = player(state.you);
  const myTurn = state.turn === state.you;
  const bidder = state.bid && player(state.bid.by);
  hudTop.replaceChildren(h('div', { class: 'panel' },
    state.palifico && h('span', { class: 'pali' }, 'Palifico : pacos sans pouvoir, valeur figée'),
    state.bid
      ? [h('div', { class: 'big' }, bidLabel(state.bid, 'lg')), h('p', { class: 'who' }, `annoncé par ${bidder ? nameOf(bidder) : 'un joueur parti'}`)]
      : h('p', { class: 'who' }, 'Aucune annonce pour l’instant.'),
    h('p', { class: 'status' }, myTurn ? h('b', {}, 'À vous de jouer.') : `Au tour de ${nameOf(player(state.turn))}.`, ` ${state.total} dés en jeu.`),
  ));
  hudBottom.replaceChildren(h('div', { class: 'dock' },
    me && me.dice && me.dice.length
      ? h('div', { class: 'myhand', 'aria-label': 'Vos dés' }, h('span', { class: 'who' }, 'Vos dés'), me.dice.map((v) => flat(v, '', '', colorOf(me.id))))
      : h('p', { class: 'hint' }, 'Vous êtes éliminé. Vous pouvez suivre la partie.'),
    myTurn ? controls() : state.calza && h('div', { class: 'acts' }, h('button', { type: 'button', onclick: () => act('calza') }, 'Calza ! (c’est exactement ça)')),
  ));
}

function renderReveal() {
  const r = state.result;
  const isHost = state.you === state.hostId;
  const win = state.winner != null && player(state.winner);
  const top = [];
  if (r.type !== 'forfait') {
    const target = player(r.target);
    const tName = target ? nameOf(target) : 'Le joueur';
    top.push(h('h2', {}, `${nameOf(player(r.by))} dit ${r.type === 'dudo' ? 'Dudo' : 'Calza'} !`));
    top.push(h('div', { class: `count ${counted ? '' : 'counting'}` }, 'Annonce :', bidLabel(r.bid), counted ? 'Sur la table :' : 'On compte…', h('strong', {}, String(counted ? r.actual : countN))));
    if (counted) {
      top.push(h('p', { class: 'status' }, r.delta > 0 ? `${tName} regagne un dé.` : `${tName} perd un dé${r.eliminated ? ' et quitte la table' : ''}.`));
      if (!win && r.nextPalifico) top.push(h('span', { class: 'pali' }, 'La prochaine manche est un palifico'));
    }
    if (!scene) { // sans 3D : les mains à plat
      const hit = (v) => v === r.bid.f || (v === 1 && !state.palifico);
      top.push(h('div', { class: 'rows' }, state.players.filter((p) => p.dice && p.dice.length).map((p) => h('div', { class: 'rrow' },
        h('span', { class: 'name' }, nameOf(p)), h('span', { class: 'myhand' }, p.dice.map((v) => flat(v, '', hit(v) ? 'hit' : 'miss', colorOf(p.id))))))));
    }
  }
  if (win && counted) top.push(h('h2', { class: 'winner' }, `${nameOf(win)} gagne la partie !`));
  hudTop.replaceChildren(h('div', { class: 'panel verdict' }, top));

  const bottom = [];
  if (counted) {
    if (win) bottom.push(isHost ? h('button', { type: 'button', class: 'primary', onclick: () => act('start') }, 'Rejouer') : h('p', { class: 'hint' }, `${nameOf(player(state.hostId))} peut relancer une partie.`));
    else bottom.push(h('button', { type: 'button', class: 'primary', onclick: () => act('next') }, 'Manche suivante'));
  }
  hudBottom.replaceChildren(h('div', { class: 'dock' }, h('div', { class: 'acts' }, bottom)));
}

function renderGame() {
  app.hidden = true; stage.hidden = false;
  stage.classList.toggle('flat', !scene);
  const map = new Map();
  labelsBox.replaceChildren(...state.players.map((p, i) => { if (scene && p.id === state.you) return ''; const el = seatLabel(p, i); map.set(p.id, el); return el; }));
  if (state.phase === 'reveal') renderReveal(); else renderBidding();
  logBox.hidden = !logOpen;
  logBox.replaceChildren(h('h3', {}, `Manche ${state.round}`), h('ol', {}, [...state.log].reverse().map((t) => h('li', {}, t))));
  if (scene) { scene.setActive(true); scene.setLabels(map); scene.sync(state); }
}

function render() {
  if (!state || !room) return renderHome();
  renderTools();
  if (state.phase === 'lobby') {
    stage.hidden = true; app.hidden = false;
    if (scene) scene.setActive(false);
    return app.replaceChildren(renderLobby());
  }
  renderGame();
}

// ---------- Démarrage ----------
const rules = $('rules');
$('rules-open').addEventListener('click', () => rules.showModal());
const soundBtn = $('sound-toggle');
function paintSound() { soundBtn.textContent = isMuted() ? 'Son : non' : 'Son : oui'; soundBtn.setAttribute('aria-pressed', String(!isMuted())); }
soundBtn.addEventListener('click', () => { setMuted(!isMuted()); paintSound(); });
paintSound();
addEventListener('pointerdown', unlock);
addEventListener('keydown', unlock);

const session = salle && store.get(`peduro:${salle}`);
const names = store.get('peduro:nom');
const savedRoom = session && session.host && store.get(`peduro:hote:${salle}`);
if (savedRoom && savedRoom.code === salle) openAsHost('', '', savedRoom);
else if (session && session.token && names) openAsGuest(names.prenom, names.nom, session.token);
else renderHome();
