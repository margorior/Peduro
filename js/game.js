// Règles du jeu (dés menteurs, façon « Dudo »). Aucune dépendance réseau ni
// d'affichage : ce fichier tourne dans le navigateur de l'hôte (global `Peduro`)
// et sous Node pour les tests (`node --test`).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Peduro = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
'use strict';

/** Entier aléatoire sans biais dans [min, max[. */
function randomInt(min, max) {
  const range = max - min;
  const limit = Math.floor(0x100000000 / range) * range;
  const buf = new Uint32Array(1);
  do { globalThis.crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return min + (buf[0] % range);
}

const MAX_DICE = 5;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 6;

const rollDie = () => randomInt(1, 7);
const fullName = (p) => `${p.prenom} ${p.nom}`.trim();
const faceName = (f, q) => (f === 1 ? (q > 1 ? 'pacos' : 'paco') : String(f));
const bidText = (b) => `${b.q} × ${faceName(b.f, b.q)}`;

function createRoom(code) {
  return {
    code, players: [], hostId: null, phase: 'lobby', turn: null, bid: null,
    bids: [], palifico: false, nextPalifico: false, round: 0, log: [],
    result: null, winner: null, nextId: 1,
  };
}

const alive = (room) => room.players.filter((p) => p.count > 0);
const totalDice = (room) => room.players.reduce((n, p) => n + p.count, 0);
const byId = (room, id) => room.players.find((p) => p.id === id);

function log(room, text) {
  room.log.push(text);
  if (room.log.length > 40) room.log.shift();
}

function nextAlive(room, fromId) {
  const n = room.players.length;
  const start = room.players.findIndex((p) => p.id === fromId);
  for (let i = 1; i <= n; i++) {
    const p = room.players[(start + i) % n];
    if (p.count > 0) return p.id;
  }
  return null;
}

/** Renvoie null si l'annonce est valide, sinon un message d'erreur. */
function bidError(prev, q, f, { palifico, total, oneDie }) {
  if (!Number.isInteger(q) || !Number.isInteger(f) || f < 1 || f > 6 || q < 1) return 'Annonce invalide.';
  if (q > total) return `Il n'y a que ${total} dés en jeu.`;
  if (!prev) {
    if (f === 1 && !palifico) return 'On ne peut pas ouvrir avec des pacos.';
    return null;
  }
  if (palifico) {
    // Seul un joueur à qui il ne reste qu'un dé peut changer la valeur.
    if (f !== prev.f && !oneDie) return 'En palifico, la valeur ne change pas (sauf si vous n’avez plus qu’un dé).';
    if (f === prev.f) return q > prev.q ? null : 'Il faut augmenter le nombre de dés.';
    return q > prev.q || (q === prev.q && f > prev.f) ? null : 'Il faut surenchérir : plus de dés, ou une valeur plus haute.';
  }
  if (prev.f !== 1 && f !== 1) {
    return q > prev.q || (q === prev.q && f > prev.f) ? null : 'Il faut surenchérir : plus de dés, ou une valeur plus haute.';
  }
  if (prev.f !== 1 && f === 1) {
    const min = Math.ceil(prev.q / 2);
    return q >= min ? null : `En pacos, il faut au moins ${min}.`;
  }
  if (prev.f === 1 && f === 1) return q > prev.q ? null : 'Il faut plus de pacos.';
  const min = prev.q * 2 + 1;
  return q >= min ? null : `Pour quitter les pacos, il faut au moins ${min} dés.`;
}

/** Pour chaque valeur 1..6 : plus petite quantité annonçable, ou null. */
function minQuantities(room, playerId) {
  const total = totalDice(room);
  const me = byId(room, playerId);
  const oneDie = !!me && me.count === 1;
  const out = {};
  for (let f = 1; f <= 6; f++) {
    out[f] = null;
    for (let q = 1; q <= total; q++) {
      if (!bidError(room.bid, q, f, { palifico: room.palifico, total, oneDie })) { out[f] = q; break; }
    }
  }
  return out;
}

function countFace(room, f) {
  let n = 0;
  for (const p of room.players) for (const d of p.dice) {
    if (d === f || (d === 1 && !room.palifico)) n++;
  }
  return n;
}

function addPlayer(room, prenom, nom, token) {
  if (room.phase !== 'lobby') throw new Error('La partie a déjà commencé.');
  if (room.players.length >= MAX_PLAYERS) throw new Error(`La salle est pleine (${MAX_PLAYERS} joueurs).`);
  const p = { id: room.nextId++, token, prenom, nom, dice: [], count: 0, hadPalifico: false, online: true };
  room.players.push(p);
  if (room.hostId === null) room.hostId = p.id;
  log(room, `${fullName(p)} rejoint la salle.`);
  return p;
}

function startGame(room, byPlayerId) {
  if (byPlayerId !== room.hostId) throw new Error("Seul l'hôte peut lancer la partie.");
  if (room.phase === 'bidding' || (room.phase === 'reveal' && !room.winner)) throw new Error('Une partie est déjà en cours.');
  if (room.players.length < MIN_PLAYERS) throw new Error('Il faut au moins 2 joueurs.');
  for (const p of room.players) { p.count = MAX_DICE; p.hadPalifico = false; }
  room.round = 0; room.winner = null; room.nextPalifico = false; room.log = [];
  const starter = room.players[randomInt(0, room.players.length)].id;
  log(room, 'La partie commence.');
  startRound(room, starter);
}

function startRound(room, starterId) {
  room.round++;
  room.phase = 'bidding';
  room.bid = null; room.bids = []; room.result = null;
  room.palifico = room.nextPalifico; room.nextPalifico = false;
  for (const p of room.players) p.dice = Array.from({ length: p.count }, rollDie).sort((a, b) => a - b);
  room.turn = starterId;
  log(room, `Manche ${room.round}${room.palifico ? ' (palifico)' : ''} : ${fullName(byId(room, starterId))} ouvre.`);
}

function requireTurn(room, playerId) {
  if (room.phase !== 'bidding') throw new Error("Ce n'est pas le moment d'annoncer.");
  if (room.turn !== playerId) throw new Error("Ce n'est pas votre tour.");
}

function placeBid(room, playerId, q, f) {
  requireTurn(room, playerId);
  const err = bidError(room.bid, q, f, { palifico: room.palifico, total: totalDice(room), oneDie: byId(room, playerId).count === 1 });
  if (err) throw new Error(err);
  room.bid = { q, f, by: playerId };
  room.bids.push(room.bid);
  log(room, `${fullName(byId(room, playerId))} annonce ${bidText(room.bid)}.`);
  room.turn = nextAlive(room, playerId);
}

function settle(room, type, callerId, targetId, delta) {
  const bid = room.bid;
  const actual = countFace(room, bid.f);
  const target = byId(room, targetId);
  const hands = room.players.filter((p) => p.count > 0).map((p) => ({ id: p.id, dice: p.dice.slice() }));
  const aliveBefore = alive(room).length;
  target.count = Math.max(0, Math.min(MAX_DICE, target.count + delta));
  const eliminated = target.count === 0;
  if (delta < 0 && target.count === 1 && !target.hadPalifico && aliveBefore > 2) {
    target.hadPalifico = true;
    room.nextPalifico = true;
  }
  const left = alive(room);
  room.result = {
    type, by: callerId, bid, actual, target: targetId, delta, eliminated, hands,
    palifico: room.palifico,
    nextStarter: eliminated ? nextAlive(room, targetId) : targetId,
  };
  room.phase = 'reveal';
  room.turn = null;
  if (eliminated) log(room, `${fullName(target)} est éliminé.`);
  if (left.length === 1) {
    room.winner = left[0].id;
    log(room, `${fullName(left[0])} remporte la partie !`);
  }
}

function dudo(room, playerId) {
  requireTurn(room, playerId);
  if (!room.bid) throw new Error("Il n'y a encore aucune annonce à contester.");
  const actual = countFace(room, room.bid.f);
  const bidder = room.bid.by;
  const loser = actual >= room.bid.q ? playerId : bidder;
  log(room, `${fullName(byId(room, playerId))} dit Dudo sur ${bidText(room.bid)} : il y en a ${actual}. ${fullName(byId(room, loser))} perd un dé.`);
  settle(room, 'dudo', playerId, loser, -1);
}

function calzaAllowed(room) {
  return !!room.bid && !room.palifico && alive(room).length > 2;
}

// Calza peut être lancé par n'importe quel joueur encore en jeu, même hors
// de son tour, sauf par l'auteur de l'annonce.
function calza(room, playerId) {
  if (room.phase !== 'bidding') throw new Error("Ce n'est pas le moment.");
  if (!room.bid) throw new Error("Il n'y a encore aucune annonce.");
  if (!calzaAllowed(room)) throw new Error("Calza n'est pas possible en palifico ni à deux joueurs.");
  if (room.bid.by === playerId) throw new Error('On ne peut pas dire Calza sur sa propre annonce.');
  if (!(byId(room, playerId).count > 0)) throw new Error('Vous êtes éliminé.');
  const actual = countFace(room, room.bid.f);
  const exact = actual === room.bid.q;
  const p = byId(room, playerId);
  const gains = exact && p.count < MAX_DICE;
  log(room, `${fullName(p)} dit Calza sur ${bidText(room.bid)} : il y en a ${actual}. ${exact ? (gains ? 'Exact, un dé regagné.' : 'Exact !') : 'Raté, un dé perdu.'}`);
  settle(room, 'calza', playerId, playerId, exact ? 1 : -1);
}

function nextRound(room) {
  if (room.phase !== 'reveal' || room.winner) throw new Error('Pas de manche à lancer.');
  startRound(room, room.result.nextStarter);
}

/** Un joueur quitte ou est exclu. */
function removePlayer(room, playerId) {
  const p = byId(room, playerId);
  if (!p) return;
  const name = fullName(p);
  const wasTurn = room.turn === playerId;
  const after = nextAlive(room, playerId);
  const inGame = room.phase !== 'lobby' && !room.winner;
  const hadDice = p.count > 0;
  room.players = room.players.filter((x) => x.id !== playerId);
  if (room.hostId === playerId) room.hostId = room.players.length ? room.players[0].id : null;
  log(room, `${name} quitte la partie.`);
  if (!inGame || !hadDice) return;
  const left = alive(room);
  if (left.length === 1) {
    room.winner = left[0].id;
    room.phase = 'reveal';
    room.turn = null;
    room.result = { type: 'forfait', hands: [], nextStarter: left[0].id };
    log(room, `${fullName(left[0])} remporte la partie !`);
  } else if (room.phase === 'bidding') {
    // La manche est relancée : les dés du joueur parti ne comptent plus.
    const keepPalifico = room.palifico;
    const starter = wasTurn ? after : room.turn;
    room.round--;
    room.nextPalifico = keepPalifico && left.length > 2;
    startRound(room, starter);
  } else if (room.result && room.result.nextStarter === playerId) {
    room.result.nextStarter = after;
  }
}

/** Ce que voit un joueur donné : jamais les dés des autres avant la révélation. */
function viewFor(room, playerId) {
  const reveal = room.phase === 'reveal' && room.result;
  const hands = reveal ? new Map(room.result.hands.map((h) => [h.id, h.dice])) : null;
  return {
    code: room.code, phase: room.phase, round: room.round, palifico: reveal ? !!room.result.palifico : room.palifico,
    you: playerId, hostId: room.hostId, turn: room.turn, winner: room.winner,
    bid: room.bid, total: totalDice(room),
    minQ: room.phase === 'bidding' ? minQuantities(room, playerId) : null,
    calza: room.phase === 'bidding' && calzaAllowed(room) && room.bid.by !== playerId && (byId(room, playerId)?.count || 0) > 0,
    players: room.players.map((p) => ({
      id: p.id, prenom: p.prenom, nom: p.nom, count: p.count, connected: !!p.online,
      dice: reveal ? (hands.get(p.id) || []) : (p.id === playerId && room.phase === 'bidding' ? p.dice : null),
      lastBid: [...room.bids].reverse().find((b) => b.by === p.id) || null,
    })),
    result: reveal ? {
      type: room.result.type, by: room.result.by, bid: room.result.bid, actual: room.result.actual,
      target: room.result.target, delta: room.result.delta, eliminated: room.result.eliminated,
      nextPalifico: room.nextPalifico,
    } : null,
    log: room.log.slice(-25),
  };
}

return {
  MAX_DICE, MIN_PLAYERS, MAX_PLAYERS, createRoom, addPlayer, startGame, startRound, placeBid, dudo, calza,
  nextRound, removePlayer, viewFor, bidError, minQuantities, countFace, totalDice, alive, byId, nextAlive, fullName,
};
});
