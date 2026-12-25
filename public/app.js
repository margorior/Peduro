'use strict';
// Client Peduro : affiche l'état envoyé par le serveur (SSE) et poste les actions.
(() => {
  const app = document.getElementById('app');
  const tools = document.getElementById('bar-tools');
  const params = new URLSearchParams(location.search);
  let salle = (params.get('salle') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  let token = null;
  let state = null;
  let source = null;
  let selQ = 1, selF = 2, turnKey = '';
  let notice = '';
  const cache = new Map(); // nœuds de dés gardés entre deux rendus pour ne pas rejouer l'animation

  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* idem */ } },
  };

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
    for (let i = 0; i < 9; i++) el.append(PIPS[v].includes(i) ? h('span', { class: 'pip', style: `grid-area:${Math.floor(i / 3) + 1}/${(i % 3) + 1}` }) : '');
    return el;
  }
  const flat = (v, size) => pips(h('span', { class: `d2 ${size || ''}`, role: 'img', 'aria-label': v === 1 ? 'paco' : String(v) }), v);
  function cube(v, i, extra) {
    const [rx, ry] = TURN[v];
    const c = h('div', { class: 'cube' });
    for (let f = 1; f <= 6; f++) c.append(pips(h('div', { class: `f f${f}` }), f));
    const die = h('div', { class: `die3 roll ${extra || ''}`, role: 'img', 'aria-label': v === 1 ? 'paco' : String(v), style: `--rx:${rx}deg;--ry:${ry}deg;--d:${(i * 0.09).toFixed(2)}s` }, c);
    // Une fois posé, le dé ne doit plus rejouer son lancer quand la page se redessine.
    c.addEventListener('animationend', () => die.classList.remove('roll'));
    return die;
  }
  function cached(key, build) {
    if (!cache.has(key)) { cache.clear(); cache.set(key, build()); }
    return cache.get(key);
  }

  const nameOf = (p) => `${p.prenom} ${p.nom}`;
  const player = (id) => state.players.find((p) => p.id === id);
  const bidLabel = (b, size) => [h('span', {}, `${b.q} ×`), flat(b.f, size)];

  function toast(msg) {
    let t = document.querySelector('.toast');
    if (!t) { t = h('div', { class: 'toast', role: 'alert' }); document.body.append(t); }
    t.textContent = msg;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.textContent = ''; }, 4500);
  }

  async function post(path, body) {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Le serveur ne répond pas.');
    return data;
  }
  const act = (type, extra) => post('/api/action', { salle, token, type, ...extra }).catch((e) => toast(e.message));

  let unloading = false;
  addEventListener('pagehide', () => { unloading = true; });
  addEventListener('beforeunload', () => { unloading = true; });

  function connect() {
    if (source) source.close();
    let heard = false;
    const es = new EventSource(`/api/events?salle=${salle}&token=${encodeURIComponent(token)}`);
    source = es;
    es.onmessage = (e) => { heard = true; state = JSON.parse(e.data); render(); };
    es.addEventListener('bye', () => leaveLocal('Vous avez quitté la salle.'));
    es.onerror = () => {
      if (unloading || source !== es) return; // la page se ferme : garder la session
      if (es.readyState !== EventSource.CLOSED) { toast('Connexion perdue, nouvelle tentative…'); return; }
      // Refus du serveur. Après une coupure on réessaie une fois ; un refus d'emblée
      // signifie que la salle n'existe plus.
      if (heard) setTimeout(() => { if (source === es) connect(); }, 2000);
      else leaveLocal("Cette salle n'existe plus.");
    };
  }

  function leaveLocal(msg) {
    if (source) source.close();
    source = null;
    store.del(`peduro:${salle}`);
    token = null; state = null; notice = msg || '';
    renderHome();
  }

  // ---------- Accueil ----------
  function renderHome() {
    tools.replaceChildren();
    const saved = store.get('peduro:nom') || {};
    const err = h('p', { class: 'error', role: 'alert' }, notice);
    notice = '';
    const prenom = h('input', { id: 'f-prenom', maxLength: 24, autocomplete: 'given-name', required: true, value: saved.prenom || '' });
    const nom = h('input', { id: 'f-nom', maxLength: 24, autocomplete: 'family-name', required: true, value: saved.nom || '' });
    const code = h('input', { id: 'f-code', maxLength: 4, placeholder: 'ABCD', autocomplete: 'off', value: salle });

    async function go(target) {
      err.textContent = '';
      if (!prenom.value.trim() || !nom.value.trim()) { err.textContent = 'Indiquez votre prénom et votre nom.'; return; }
      if (target === 'join' && code.value.trim().length !== 4) { err.textContent = 'Le code de salle fait 4 lettres.'; return; }
      try {
        const r = await post('/api/join', { prenom: prenom.value, nom: nom.value, salle: target === 'join' ? code.value.trim() : '' });
        store.set('peduro:nom', { prenom: prenom.value.trim(), nom: nom.value.trim() });
        salle = r.salle; token = r.token;
        store.set(`peduro:${salle}`, { token });
        history.replaceState(null, '', `?salle=${salle}`);
        connect();
      } catch (e) { err.textContent = e.message; }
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
        h('p', { class: 'lede' }, 'Le jeu de dés menteurs, en ligne, de 2 à 6 joueurs. Créez une salle, envoyez le lien à vos amis, et que le meilleur menteur gagne.'),
        h('div', { class: 'demo', 'aria-hidden': 'true' }, [1, 5, 3, 6, 2].map((v, i) => cube(v, i))),
      ),
      form,
    ));
  }

  // ---------- Barre ----------
  function renderTools() {
    const link = `${location.origin}${location.pathname}?salle=${salle}`;
    tools.replaceChildren(
      h('span', {}, 'Salle ', h('span', { class: 'code' }, salle)),
      h('button', { type: 'button', class: 'ghost', onclick: (e) => copy(link, e.currentTarget) }, 'Copier le lien'),
      h('button', { type: 'button', class: 'ghost', onclick: () => act('leave') }, 'Quitter'),
    );
  }
  function copy(text, btn) {
    const done = () => { const t = btn.textContent; btn.textContent = 'Lien copié'; setTimeout(() => { btn.textContent = t; }, 1500); };
    navigator.clipboard.writeText(text).then(done, () => toast(text));
  }

  // ---------- Salon ----------
  function renderLobby() {
    const isHost = state.you === state.hostId;
    const link = `${location.origin}${location.pathname}?salle=${salle}`;
    const n = state.players.length;
    return h('section', { class: 'lobby' },
      h('h1', {}, `Salle ${salle}`),
      h('div', { class: 'card form' },
        h('label', { for: 'f-link' }, 'Envoyez ce lien aux autres joueurs'),
        h('div', { class: 'invite' },
          h('input', { id: 'f-link', readOnly: true, value: link, onfocus: (e) => e.target.select() }),
          h('button', { type: 'button', onclick: (e) => copy(link, e.currentTarget) }, 'Copier')),
      ),
      h('ol', { class: 'plist' }, state.players.map((p, i) => h('li', {},
        h('span', { class: 'seat-n' }, String(i + 1)),
        h('span', { class: 'grow' }, nameOf(p)),
        p.id === state.you && h('span', { class: 'tag you' }, 'vous'),
        p.id === state.hostId && h('span', { class: 'tag' }, 'hôte'),
        !p.connected && h('span', { class: 'tag off' }, 'hors ligne'),
        isHost && p.id !== state.you && h('button', { type: 'button', class: 'ghost small', onclick: () => act('kick', { target: p.id }) }, 'Retirer'),
      ))),
      isHost
        ? h('button', { type: 'button', class: 'primary', disabled: n < 2, onclick: () => act('start') }, n < 2 ? 'En attente d’un deuxième joueur…' : `Lancer la partie à ${n}`)
        : h('p', { class: 'hint' }, `${nameOf(player(state.hostId))} lancera la partie. ${n} joueur${n > 1 ? 's' : ''} sur 6.`),
    );
  }

  // ---------- Partie ----------
  function seat(p) {
    const out = p.count === 0;
    return h('div', { class: `seat ${state.turn === p.id ? 'turn' : ''} ${out ? 'out' : ''}` },
      h('div', { class: 'name' }, nameOf(p)),
      h('div', { class: 'tags' },
        p.id === state.you && h('span', { class: 'tag you' }, 'vous'),
        out && h('span', { class: 'tag' }, 'éliminé'),
        !p.connected && h('span', { class: 'tag off' }, 'hors ligne'),
        !p.connected && p.id !== state.you && h('button', { type: 'button', class: 'ghost small', onclick: () => act('kick', { target: p.id }) }, 'Exclure'),
      ),
      h('div', { class: 'backs', role: 'img', 'aria-label': `${p.count} dés` }, Array.from({ length: p.count }, () => h('i'))),
      h('div', { class: 'last' }, p.lastBid ? bidLabel(p.lastBid, 'sm') : (state.turn === p.id ? 'réfléchit…' : '')),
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
          onclick: () => { selF = f; selQ = Math.max(min[f], f === 1 || state.bid?.f === 1 ? min[f] : selQ); if (selQ < min[f]) selQ = min[f]; render(); },
        }, flat(f)))),
      ),
      h('div', { class: 'acts' },
        !none && h('button', { type: 'button', class: 'primary', onclick: () => act('bid', { q: selQ, f: selF }) }, `Annoncer ${selQ} × ${selF === 1 ? 'paco' : selF}`),
        state.bid && h('button', { type: 'button', class: 'danger', onclick: () => act('dudo') }, 'Dudo !'),
      ),
    );
  }

  function renderBidding() {
    const me = player(state.you);
    const myTurn = state.turn === state.you;
    const bidder = state.bid && player(state.bid.by);
    return [
      h('div', { class: 'center' },
        state.palifico && h('span', { class: 'pali' }, 'Palifico : pacos sans pouvoir, valeur figée'),
        state.bid
          ? [h('div', { class: 'big' }, bidLabel(state.bid, 'lg')), h('p', { class: 'who' }, `annoncé par ${bidder ? nameOf(bidder) : 'un joueur parti'}`)]
          : h('p', { class: 'who' }, 'Aucune annonce pour l’instant.'),
        h('p', { class: 'status' }, myTurn ? h('b', {}, 'À vous de jouer.') : `Au tour de ${nameOf(player(state.turn))}.`, ` ${state.total} dés en jeu.`),
      ),
      h('div', { class: 'mine' },
        me && me.dice && me.dice.length
          ? cached(`hand:${state.round}:${me.dice.join('')}`, () => h('div', { class: 'hand', 'aria-label': 'Vos dés' }, me.dice.map((v, i) => cube(v, i))))
          : h('p', { class: 'hint' }, 'Vous êtes éliminé. Vous pouvez suivre la partie.'),
        myTurn && controls(),
        state.calza && h('button', { type: 'button', onclick: () => act('calza') }, 'Calza ! (c’est exactement ça)'),
      ),
    ];
  }

  function renderReveal() {
    const r = state.result;
    const isHost = state.you === state.hostId;
    const win = state.winner != null && player(state.winner);
    const parts = [];
    if (r.type !== 'forfait') {
      const target = player(r.target);
      const tName = target ? nameOf(target) : 'Le joueur';
      const hit = (v) => v === r.bid.f || (v === 1 && !state.palifico);
      const outcome = r.delta > 0 ? `${tName} regagne un dé.` : `${tName} perd un dé${r.eliminated ? ' et quitte la table' : ''}.`;
      const caller = player(r.by);
      parts.push(h('div', { class: 'verdict' },
        h('h2', {}, `${caller ? nameOf(caller) : 'Un joueur'} dit ${r.type === 'dudo' ? 'Dudo' : 'Calza'} !`),
        h('div', { class: 'count' }, 'Annonce :', bidLabel(r.bid), '— en réalité :', h('strong', {}, String(r.actual))),
        h('p', { class: 'status' }, outcome),
        !win && r.nextPalifico && h('span', { class: 'pali' }, 'La prochaine manche est un palifico'),
      ));
      parts.push(cached(`reveal:${state.round}`, () => h('div', { class: 'rows' },
        state.players.filter((p) => p.dice && p.dice.length).map((p, row) => h('div', { class: 'rrow' },
          h('div', { class: 'name' }, nameOf(p)),
          h('div', { class: 'hand' }, p.dice.map((v, i) => cube(v, row * 2 + i, hit(v) ? 'hit' : 'miss'))))))));
    }
    if (win) {
      parts.push(h('div', { class: 'verdict winner' },
        h('h2', {}, `${nameOf(win)} gagne la partie !`),
        isHost ? h('button', { type: 'button', class: 'primary', onclick: () => act('start') }, 'Rejouer')
          : h('p', { class: 'hint' }, `${nameOf(player(state.hostId))} peut relancer une partie.`)));
    } else {
      parts.push(h('div', { class: 'verdict' }, h('button', { type: 'button', class: 'primary', onclick: () => act('next') }, 'Manche suivante')));
    }
    return h('div', { class: 'reveal' }, parts);
  }

  function render() {
    if (!state) return renderHome();
    renderTools();
    if (state.phase === 'lobby') return app.replaceChildren(renderLobby());
    app.replaceChildren(h('section', { class: 'game' },
      h('div', { class: 'table' },
        h('div', { class: 'seats' }, state.players.map(seat)),
        state.phase === 'reveal' ? renderReveal() : renderBidding(),
      ),
      h('aside', { class: 'log' }, h('h3', {}, `Manche ${state.round}`), h('ol', {}, [...state.log].reverse().map((t) => h('li', {}, t)))),
    ));
  }

  // ---------- Démarrage ----------
  const rules = document.getElementById('rules');
  document.getElementById('rules-open').addEventListener('click', () => rules.showModal());
  const session = salle && store.get(`peduro:${salle}`);
  if (session && session.token) { token = session.token; connect(); }
  renderHome();
})();
