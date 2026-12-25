// Réseau pair-à-pair (WebRTC via PeerJS). Le navigateur de l'hôte fait office
// de serveur : il tient l'état de la partie, tire les dés et n'envoie à chaque
// joueur que ce qu'il a le droit de voir. Aucun serveur à héberger.
const G = window.Peduro;
const PREFIX = 'peduro-v1-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* idem */ } },
};
export { store };

/** Options PeerJS. `localStorage['peduro:peer'] = "hôte:port"` pointe vers un serveur de signalisation local (développement). */
function peerOptions() {
  const dev = store.get('peduro:peer');
  if (typeof dev === 'string' && dev.includes(':')) {
    const [host, port] = dev.split(':');
    return { host, port: Number(port), path: '/', secure: false };
  }
  return {};
}

export function newCode() {
  const buf = new Uint32Array(4);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => LETTERS[n % LETTERS.length]).join('');
}
export function newToken() {
  const buf = new Uint8Array(16);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function cleanName(v, label) {
  const s = String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
  if (!s) throw new Error(`Indiquez votre ${label}.`);
  return s;
}

/**
 * Ouvre une salle en tant qu'hôte. `saved` reprend une partie après rechargement.
 * Rappels : onState(vue), onError(message), onStatus('ok' | 'reconnexion'), onFatal(message).
 */
export function hostRoom({ code, prenom, nom, saved, onState, onError, onStatus, onFatal }) {
  const key = `peduro:hote:${code}`;
  let room;
  if (saved) {
    room = saved;
    for (const p of room.players) p.online = p.id === room.hostId;
  } else {
    room = G.createRoom(code);
    G.addPlayer(room, cleanName(prenom, 'prénom'), cleanName(nom, 'nom'), 'hote');
  }
  const me = room.hostId;
  const conns = new Map(); // id du joueur → connexion
  const seen = new Map(); // id du joueur → dernier signe de vie
  let peer = null, closed = false, tries = 0, opened = false;

  function push() {
    store.set(key, room);
    for (const p of room.players) {
      if (p.id === me) continue;
      const c = conns.get(p.id);
      if (c && c.open) c.send({ t: 'etat', vue: G.viewFor(room, p.id) });
    }
    onState(G.viewFor(room, me));
  }

  function drop(id, reason) {
    const c = conns.get(id);
    conns.delete(id); seen.delete(id);
    if (c) { try { if (c.open) c.send({ t: 'fin', raison: reason }); } catch { /* déjà fermée */ } setTimeout(() => c.close(), 300); }
  }

  const actions = {
    start: (p) => G.startGame(room, p.id),
    bid: (p, m) => G.placeBid(room, p.id, Number(m.q), Number(m.f)),
    dudo: (p) => G.dudo(room, p.id),
    calza: (p) => G.calza(room, p.id),
    next: () => G.nextRound(room),
    leave: (p) => {
      if (p.id === me) throw new Error('L’hôte ne peut pas quitter sans fermer la salle.');
      G.removePlayer(room, p.id); drop(p.id, 'Vous avez quitté la salle.');
    },
    kick: (p, m) => {
      const target = G.byId(room, Number(m.target));
      if (!target || target.id === me) throw new Error('Joueur introuvable.');
      if (target.online && !(room.phase === 'lobby' && p.id === me)) throw new Error('On ne peut exclure qu’un joueur déconnecté.');
      G.removePlayer(room, target.id); drop(target.id, 'Vous avez été retiré de la salle.');
    },
  };

  function run(playerId, msg) {
    const p = G.byId(room, playerId);
    if (!p) throw new Error('Vous ne faites pas partie de cette salle.');
    const fn = Object.hasOwn(actions, msg.type) ? actions[msg.type] : null;
    if (!fn) throw new Error('Action inconnue.');
    fn(p, msg);
    push();
  }

  function onData(conn, msg) {
    if (!msg || typeof msg !== 'object') return;
    try {
      if (msg.t === 'entrer') {
        let p = room.players.find((x) => x.token === msg.jeton && x.id !== me);
        if (!p) {
          if (typeof msg.jeton !== 'string' || msg.jeton.length < 16 || msg.jeton.length > 64) throw new Error('Demande invalide.');
          const pr = cleanName(msg.prenom, 'prénom'), no = cleanName(msg.nom, 'nom');
          const full = `${pr} ${no}`.toLowerCase();
          if (room.players.some((x) => G.fullName(x).toLowerCase() === full)) throw new Error('Quelqu’un porte déjà ce nom dans la salle.');
          p = G.addPlayer(room, pr, no, msg.jeton);
        }
        const old = conns.get(p.id);
        if (old && old !== conn) old.close();
        conns.set(p.id, conn); seen.set(p.id, Date.now());
        conn.playerId = p.id; p.online = true;
        push();
      } else if (conn.playerId != null) {
        seen.set(conn.playerId, Date.now());
        if (msg.t === 'action') run(conn.playerId, msg);
      }
    } catch (e) {
      if (conn.open) conn.send({ t: conn.playerId == null ? 'refus' : 'erreur', erreur: e.message });
    }
  }

  function open() {
    if (closed) return;
    peer = new window.Peer(PREFIX + code, peerOptions());
    peer.on('open', () => { opened = true; tries = 0; onStatus('ok'); push(); });
    peer.on('connection', (conn) => {
      conn.on('data', (m) => onData(conn, m));
      conn.on('close', () => {
        const p = conn.playerId != null && G.byId(room, conn.playerId);
        if (p && conns.get(p.id) === conn) { conns.delete(p.id); p.online = false; push(); }
      });
    });
    peer.on('disconnected', () => { if (!closed) { onStatus('reconnexion'); setTimeout(() => { if (!closed && peer.disconnected && !peer.destroyed) peer.reconnect(); }, 1500); } });
    peer.on('error', (err) => {
      if (closed) return;
      if (err.type === 'unavailable-id') {
        // Après un rechargement, l'ancien identifiant met quelques secondes à se libérer.
        peer.destroy();
        if ((saved || opened) && tries++ < 12) setTimeout(open, 1500);
        else onFatal(saved ? 'Impossible de rouvrir la salle. Elle est peut-être ouverte dans un autre onglet.' : 'code-pris');
      } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
        onStatus('reconnexion');
        if (!opened && tries++ < 5) { peer.destroy(); setTimeout(open, 2000); } else if (!opened) onFatal('Impossible de joindre le service de mise en relation. Vérifiez votre connexion.');
      } else if (err.type === 'browser-incompatible') {
        onFatal('Ce navigateur ne permet pas le jeu en ligne (WebRTC indisponible).');
      }
    });
  }
  open();

  // Un joueur dont on n'a plus de nouvelles passe « hors ligne ».
  const watch = setInterval(() => {
    let changed = false;
    for (const p of room.players) {
      if (p.id === me) continue;
      const c = conns.get(p.id);
      const alive = c && c.open && Date.now() - (seen.get(p.id) || 0) < 12000;
      if (p.online !== !!alive) { p.online = !!alive; changed = true; }
    }
    if (changed) push();
  }, 4000);

  return {
    code, host: true,
    act(type, extra) { try { run(me, { type, ...extra }); } catch (e) { onError(e.message); } },
    close() {
      closed = true; clearInterval(watch); store.del(key);
      for (const id of [...conns.keys()]) drop(id, 'L’hôte a fermé la salle.');
      setTimeout(() => peer && peer.destroy(), 500);
    },
  };
}

/** Rejoint la salle d'un hôte. Rappels : onState, onError, onStatus, onBye(message). */
export function joinRoom({ code, prenom, nom, token, onState, onError, onStatus, onBye }) {
  let peer = null, conn = null, closed = false, joined = false, misses = 0, timer = null, ping = null;

  function end(msg) { if (closed) return; api.close(); onBye(msg); }
  function retry(delay) {
    if (closed) return;
    clearTimeout(timer);
    onStatus('reconnexion');
    timer = setTimeout(connect, delay);
  }

  function connect() {
    if (closed || !peer || peer.destroyed) return;
    if (peer.disconnected) { peer.reconnect(); return retry(2000); }
    if (conn) { conn.removeAllListeners(); conn.close(); }
    const c = conn = peer.connect(PREFIX + code, { reliable: true });
    const giveUp = setTimeout(() => { if (!c.open && conn === c) { misses++; check(); } }, 9000);
    c.on('open', () => { clearTimeout(giveUp); misses = 0; c.send({ t: 'entrer', prenom, nom, jeton: token }); });
    c.on('data', (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'etat') { joined = true; onStatus('ok'); onState(m.vue); }
      else if (m.t === 'erreur') onError(String(m.erreur));
      else if (m.t === 'refus') end(String(m.erreur));
      else if (m.t === 'fin') end(String(m.raison));
    });
    c.on('close', () => { clearTimeout(giveUp); if (conn === c) retry(2000); });
    c.on('error', () => { clearTimeout(giveUp); if (conn === c) { misses++; check(); } });
  }
  function check() {
    if (!joined && misses >= 2) end("Cette salle n'existe pas, ou son hôte est hors ligne.");
    else retry(2500);
  }

  peer = new window.Peer(peerOptions());
  peer.on('open', connect);
  peer.on('disconnected', () => { if (!closed) setTimeout(() => { if (!closed && peer.disconnected && !peer.destroyed) peer.reconnect(); }, 1500); });
  peer.on('error', (err) => {
    if (closed) return;
    if (err.type === 'peer-unavailable') { misses++; check(); }
    else if (err.type === 'browser-incompatible') end('Ce navigateur ne permet pas le jeu en ligne (WebRTC indisponible).');
    else if (!joined && ++misses >= 4) end('Impossible de joindre le service de mise en relation. Vérifiez votre connexion.');
    else onStatus('reconnexion');
  });
  ping = setInterval(() => { if (conn && conn.open) conn.send({ t: 'ping' }); }, 4000);

  const api = {
    code, host: false,
    act(type, extra) {
      if (conn && conn.open) conn.send({ t: 'action', type, ...extra });
      else onError('Connexion à l’hôte perdue, nouvelle tentative…');
    },
    close() { closed = true; clearTimeout(timer); clearInterval(ping); if (peer) peer.destroy(); },
  };
  return api;
}
