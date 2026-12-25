# Peduro

Le jeu de dés menteurs en ligne, de 2 à 6 joueurs. Chacun ouvre la même adresse,
entre son prénom et son nom, et lance ses dés (animés en 3D).

## Lancer

```
node server.js
```

Puis ouvrir http://localhost:3000. Aucune dépendance à installer (Node 18 ou plus).
Le port se règle avec la variable `PORT`.

## Jouer

1. Un joueur crée une salle et envoie le lien (`…/?salle=ABCD`) aux autres.
2. L'hôte lance la partie dès qu'il y a au moins 2 joueurs (6 au maximum).
3. Les règles complètes sont dans le bouton « Règles » : pacos jokers, Dudo,
   Calza (même hors de son tour), palifico.

Recharger la page ne fait pas perdre sa place. Un joueur déconnecté peut être
exclu par les autres pour ne pas bloquer la table.

## Mettre en ligne

N'importe quel hébergeur Node convient. Le fichier `render.yaml` permet un
déploiement gratuit sur Render : « New » → « Blueprint » → choisir ce dépôt.
Les parties vivent en mémoire : elles disparaissent si le serveur redémarre.

## Code

- `game.js` : les règles, sans réseau.
- `server.js` : HTTP + Server-Sent Events. Les dés sont tirés sur le serveur et
  chaque joueur ne reçoit que les siens jusqu'à la révélation.
- `public/` : l'interface.
- `npm test` : tests des règles.
