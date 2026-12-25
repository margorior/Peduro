'use strict';
// Serveur Peduro : HTTP + Server-Sent Events, sans aucune dépendance.
//   node server.js   →  http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const G = require('./game');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const ROOM_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ROOMS = 2000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

const rooms = new Map();

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let code = '';
    for (let i = 0; i < 4; i++) code += letters[crypto.randomInt(0, letters.length)];
    if (!rooms.has(code)) return code;
  }
}

function cleanName(v, label) {
  const s = String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
  if (!s) throw new Error(`Indiquez votre ${label}.`);
  return s;
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 4096) { reject(new Error('Requête trop longue.')); req.destroy(); }
    });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { reject(new Error('Requête illisible.')); } });
    req.on('error', reject);
  });
}

function broadcast(room) {
  room.touched = Date.now();
  for (const p of room.players) {
    if (!p.streams.size) continue;
    const msg = `data: ${JSON.stringify(G.viewFor(room, p.id))}\n\n`;
    for (const res of p.streams) res.write(msg);
  }
}

function auth(body) {
  const room = rooms.get(String(body.salle || '').toUpperCase());
  if (!room) throw new Error("Cette salle n'existe pas ou a expiré.");
  const player = room.players.find((p) => p.token === body.token);
  if (!player) throw new Error("Vous ne faites pas partie de cette salle.");
  return { room, player };
}

const actions = {
  start: (room, p) => G.startGame(room, p.id),
  bid: (room, p, b) => G.placeBid(room, p.id, Number(b.q), Number(b.f)),
  dudo: (room, p) => G.dudo(room, p.id),
  calza: (room, p) => G.calza(room, p.id),
  next: (room) => G.nextRound(room),
  leave: (room, p) => kick(room, p.id),
  kick: (room, p, b) => {
    const target = G.byId(room, Number(b.target));
    if (!target) throw new Error('Joueur introuvable.');
    const allowed = target.streams.size === 0 || (room.phase === 'lobby' && p.id === room.hostId);
    if (!allowed) throw new Error('On ne peut exclure qu’un joueur déconnecté.');
    kick(room, target.id);
  },
};

function kick(room, id) {
  const target = G.byId(room, id);
  const streams = target ? [...target.streams] : [];
  G.removePlayer(room, id);
  for (const res of streams) { res.write('event: bye\ndata: {}\n\n'); res.end(); }
  if (!room.players.length) rooms.delete(room.code);
}

async function api(req, res, url) {
  if (req.method === 'POST' && url.pathname === '/api/join') {
    const body = await readJson(req);
    const prenom = cleanName(body.prenom, 'prénom');
    const nom = cleanName(body.nom, 'nom');
    let room;
    if (body.salle) {
      room = rooms.get(String(body.salle).toUpperCase());
      if (!room) throw new Error("Cette salle n'existe pas ou a expiré.");
    } else {
      if (rooms.size >= MAX_ROOMS) throw new Error('Trop de parties en cours, réessayez plus tard.');
      room = G.createRoom(newCode());
      rooms.set(room.code, room);
    }
    const same = (p) => G.fullName(p).toLowerCase() === `${prenom} ${nom}`.toLowerCase();
    if (room.players.some(same)) throw new Error('Quelqu’un porte déjà ce nom dans la salle.');
    const token = crypto.randomBytes(18).toString('base64url');
    try {
      G.addPlayer(room, prenom, nom, token);
    } catch (e) {
      if (!room.players.length) rooms.delete(room.code);
      throw e;
    }
    broadcast(room);
    return send(res, 200, { salle: room.code, token });
  }

  if (req.method === 'POST' && url.pathname === '/api/action') {
    const body = await readJson(req);
    const { room, player } = auth(body);
    const fn = Object.hasOwn(actions, body.type) ? actions[body.type] : null;
    if (!fn) throw new Error('Action inconnue.');
    fn(room, player, body);
    broadcast(room);
    return send(res, 200, { ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/events') {
    const { room, player } = auth({ salle: url.searchParams.get('salle'), token: url.searchParams.get('token') });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    player.streams.add(res);
    broadcast(room);
    req.on('close', () => {
      player.streams.delete(res);
      if (rooms.get(room.code) === room) broadcast(room);
    });
    return;
  }
  send(res, 404, { error: 'Introuvable.' });
}

function serveStatic(res, url) {
  const name = url.pathname === '/' ? 'index.html' : path.basename(url.pathname);
  const file = path.join(PUBLIC, name);
  const type = TYPES[path.extname(name)];
  if (!type || !fs.existsSync(file)) { res.writeHead(404); return res.end('Introuvable'); }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    api(req, res, url).catch((e) => { if (!res.headersSent) send(res, 400, { error: e.message }); });
  } else if (req.method === 'GET') {
    serveStatic(res, url);
  } else {
    res.writeHead(405); res.end();
  }
});

// Battement de cœur SSE (garde les connexions ouvertes derrière un proxy) et ménage.
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    let open = 0;
    for (const p of room.players) for (const res of p.streams) { res.write(': ping\n\n'); open++; }
    if (open) room.touched = now;
    else if (now - room.touched > ROOM_TTL_MS) rooms.delete(room.code);
  }
}, 20000).unref();

if (require.main === module) server.listen(PORT, () => console.log(`Peduro : http://localhost:${PORT}`));
module.exports = { server, rooms };
