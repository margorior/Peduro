'use strict';
// Petit serveur de fichiers pour essayer le site en local : node dev-server.js
// (En ligne, le site est servi tel quel par GitHub Pages : aucun serveur requis.)
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const rel = path.normalize(url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
  const file = path.join(__dirname, rel);
  const type = TYPES[path.extname(file)];
  if (rel.startsWith('..') || !type || !fs.existsSync(file)) { res.writeHead(404); return res.end('Introuvable'); }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`Peduro : http://localhost:${PORT}`));
