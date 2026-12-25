# Peduro

Le jeu de dés menteurs en ligne, de 2 à 6 joueurs, autour d'une table en 3D.
Chacun ouvre la même adresse, entre son prénom et son nom, secoue son gobelet
et lance ses dés.

C'est un site statique : pas de serveur à héberger, GitHub Pages suffit.

## Mettre en ligne avec GitHub Pages

1. Dans le dépôt : **Settings → Pages**.
2. « Source » : **Deploy from a branch**, choisir la branche et le dossier **/ (root)**.
3. Après une minute, le jeu est à l'adresse `https://<compte>.github.io/Peduro/`.

GitHub Pages demande un dépôt public (ou un compte GitHub payant pour un dépôt privé).

## Jouer

1. Un joueur crée une salle et envoie le lien (`…/?salle=ABCD`) aux autres.
2. L'hôte lance la partie dès qu'il y a au moins 2 joueurs (6 au maximum).
3. Les règles complètes sont dans le bouton « Règles » : pacos jokers, Dudo,
   Calza (même hors de son tour), palifico.

## Comment ça marche

Les joueurs sont reliés directement entre eux (WebRTC, bibliothèque PeerJS).
Le navigateur de l'hôte tient la partie : il tire les dés et n'envoie à chacun
que les siens jusqu'à la révélation. Conséquences :

- l'hôte doit garder son onglet ouvert (il peut le recharger, la partie reprend) ;
- les invités peuvent recharger la page sans perdre leur place ;
- la mise en relation passe par le service public gratuit de PeerJS ; sur
  certains réseaux très filtrés (entreprise, école) la connexion peut échouer.

## Essayer en local

```
node dev-server.js
```

Puis ouvrir http://localhost:3000. `npm test` lance les tests des règles.

## Code

- `js/game.js` : les règles, sans réseau ni affichage.
- `js/net.js` : hôte et invités en pair-à-pair.
- `js/scene.js` : la table 3D (three.js).
- `js/sound.js` : les sons, synthétisés.
- `js/app.js`, `index.html`, `style.css` : l'interface.
- `vendor/` : three.js et PeerJS (licence MIT), copiés tels quels.
