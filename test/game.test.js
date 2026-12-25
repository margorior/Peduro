'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../js/game');

function table(n) {
  const room = G.createRoom('TEST');
  for (let i = 0; i < n; i++) G.addPlayer(room, `P${i + 1}`, 'Test', `tok${i}`);
  G.startGame(room, room.hostId);
  return room;
}
const ok = (prev, q, f, o = {}) => G.bidError(prev, q, f, { palifico: false, total: 30, ...o }) === null;

test('surenchères normales', () => {
  assert.ok(!ok(null, 2, 1), 'pas d’ouverture aux pacos');
  assert.ok(ok(null, 2, 1, { palifico: true }));
  const prev = { q: 4, f: 3 };
  assert.ok(ok(prev, 5, 2));
  assert.ok(ok(prev, 4, 5));
  assert.ok(!ok(prev, 4, 3));
  assert.ok(!ok(prev, 4, 2));
  assert.ok(!ok(prev, 3, 6));
  assert.ok(!ok(prev, 31, 6), 'pas plus que le total');
});

test('passage aux pacos et retour', () => {
  assert.ok(ok({ q: 7, f: 4 }, 4, 1));
  assert.ok(!ok({ q: 7, f: 4 }, 3, 1));
  assert.ok(ok({ q: 3, f: 1 }, 4, 1));
  assert.ok(!ok({ q: 3, f: 1 }, 3, 1));
  assert.ok(ok({ q: 3, f: 1 }, 7, 2));
  assert.ok(!ok({ q: 3, f: 1 }, 6, 6));
});

test('palifico : valeur figée sauf pour un joueur à un dé', () => {
  const prev = { q: 2, f: 4 };
  assert.ok(ok(prev, 3, 4, { palifico: true }));
  assert.ok(!ok(prev, 3, 5, { palifico: true }));
  assert.ok(!ok(prev, 2, 4, { palifico: true }));
  assert.ok(ok(prev, 2, 5, { palifico: true, oneDie: true }));
  assert.ok(ok(prev, 3, 1, { palifico: true, oneDie: true }));
  assert.ok(!ok(prev, 2, 3, { palifico: true, oneDie: true }));
});

test('dudo : les pacos comptent, le perdant ouvre', () => {
  const room = table(3);
  const [a, b, c] = room.players;
  a.dice = [1, 1, 3, 4, 5]; b.dice = [3, 3, 2, 2, 6]; c.dice = [6, 6, 6, 5, 4];
  room.turn = a.id;
  G.placeBid(room, a.id, 5, 3); // 2 pacos + 3 trois = 5 : juste
  assert.strictEqual(room.turn, b.id);
  G.dudo(room, b.id);
  assert.strictEqual(room.result.actual, 5);
  assert.strictEqual(b.count, 4);
  assert.strictEqual(room.result.nextStarter, b.id);
  // Les autres joueurs voient toutes les mains à la révélation.
  assert.deepStrictEqual(G.viewFor(room, c.id).players[0].dice, [1, 1, 3, 4, 5]);
  G.nextRound(room);
  assert.strictEqual(room.turn, b.id);
  assert.strictEqual(b.dice.length, 4);
});

test('les dés des autres restent cachés pendant les annonces', () => {
  const room = table(3);
  const v = G.viewFor(room, room.players[0].id);
  assert.strictEqual(v.players[0].dice.length, 5);
  assert.strictEqual(v.players[1].dice, null);
  assert.ok(!JSON.stringify(v).includes('tok'), 'aucun jeton dans la vue');
});

test('calza : hors tour, exact regagne un dé, pas pour l’annonceur', () => {
  const room = table(3);
  const [a, b, c] = room.players;
  c.count = 3;
  a.dice = [2, 2, 3, 4, 5]; b.dice = [2, 6, 6, 6, 6]; c.dice = [1, 5, 5];
  room.turn = a.id;
  G.placeBid(room, a.id, 4, 2);
  assert.throws(() => G.calza(room, a.id));
  assert.ok(G.viewFor(room, c.id).calza);
  assert.ok(!G.viewFor(room, a.id).calza);
  G.calza(room, c.id); // ce n'est pas son tour
  assert.strictEqual(c.count, 4);
  assert.strictEqual(room.result.nextStarter, c.id);
});

test('palifico déclenché une seule fois, pacos sans pouvoir', () => {
  const room = table(3);
  const [a, b, c] = room.players;
  b.count = 2;
  a.dice = [2, 2, 2, 2, 2]; b.dice = [3, 3]; c.dice = [4, 4, 4, 4, 4];
  room.turn = a.id;
  G.placeBid(room, a.id, 5, 2);
  G.dudo(room, b.id);
  assert.strictEqual(b.count, 1);
  G.nextRound(room);
  assert.ok(room.palifico);
  assert.strictEqual(room.turn, b.id);
  a.dice = [1, 1, 5, 5, 5]; b.dice = [5]; c.dice = [5, 2, 2, 2, 2];
  assert.strictEqual(G.countFace(room, 5), 5);
  assert.throws(() => G.calza(room, a.id));
  G.placeBid(room, b.id, 1, 1); // ouverture aux pacos permise
  assert.throws(() => G.placeBid(room, c.id, 2, 3)); // c a 5 dés : valeur figée
  G.placeBid(room, c.id, 2, 1);
  G.placeBid(room, a.id, 3, 1);
  G.dudo(room, b.id); // 2 pacos seulement : a perd
  assert.strictEqual(a.count, 4);
  G.nextRound(room);
  assert.ok(!room.palifico);
});

test('élimination, victoire et départ en cours de partie', () => {
  const room = table(2);
  const [a, b] = room.players;
  b.count = 1;
  a.dice = [6, 6, 6, 6, 6]; b.dice = [2];
  room.turn = b.id;
  G.placeBid(room, b.id, 3, 2);
  G.dudo(room, a.id);
  assert.strictEqual(room.winner, a.id);
  assert.throws(() => G.nextRound(room));
  G.startGame(room, room.hostId);
  assert.strictEqual(b.count, 5);

  const r3 = table(3);
  const gone = r3.turn;
  G.removePlayer(r3, gone);
  assert.strictEqual(r3.players.length, 2);
  assert.strictEqual(r3.phase, 'bidding');
  assert.notStrictEqual(r3.turn, gone);
  assert.ok(r3.hostId !== null);
});

test('parties aléatoires complètes sans blocage', () => {
  for (let n = 2; n <= 6; n++) {
    const room = table(n);
    for (let step = 0; step < 5000 && !room.winner; step++) {
      if (room.phase === 'reveal') { G.nextRound(room); continue; }
      const min = G.minQuantities(room, room.turn);
      const faces = Object.keys(min).filter((f) => min[f] != null).map(Number);
      if (room.bid && (!faces.length || Math.random() < 0.3)) G.dudo(room, room.turn);
      else { const f = faces[Math.floor(Math.random() * faces.length)]; G.placeBid(room, room.turn, min[f], f); }
    }
    assert.ok(room.winner, `partie à ${n} terminée`);
    assert.strictEqual(G.alive(room).length, 1);
  }
});
