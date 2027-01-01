# e-Control

Contrôle technique des véhicules, sur iPad, pour les commissaires techniques de la Ligue du sport automobile de Polynésie française.
Adresse : https://e-control.lsa-pf.org. Démonstration sans compte : https://e-control.lsa-pf.org/?demo

| Fichier | Rôle |
|---|---|
| `moteur.js` | Fiche de 24 points et règles du contrôle (états, blocage, concertation, signature) |
| `app.js` | Écrans et actions |
| `base-firebase.js` | Base de la Ligue, connexion Google, hors réseau |
| `base-demo.js` | Démonstration et épreuve d'essai (pilotes inventés) |
| `sw.js` | Ouverture sans réseau. Changer `VERSION` à chaque mise en ligne, ainsi que les `?v=` de `sw.js` et `index.html` et `VERSION_OUTIL` dans `app.js` (un essai le vérifie) |

Essais du moteur : `node --test tests/moteur.test.js`.
Règles Storage (photos) : `storage-pc-course-20261231.rules`, sur le Drive de la Ligue, à publier dans la console Firebase.
Les règles Firestore sont celles, communes, de la base du PC course ; elles se publient dans la console Firebase.
