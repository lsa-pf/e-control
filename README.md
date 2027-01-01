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

## Connexion
- **iPad partagé** : il reste connecté avec le compte Google de l'association à qui il appartient (rôle « iPad partagé », sans accès à la gestion). Chaque commissaire touche son nom et tape son code à 4 chiffres, même sans réseau. Démonstration : `?demo&ipad`.
- **Administrateur** : compte Google de la Ligue. Il ajoute les noms et les codes dans « Gestion ».
- **Commissaire sur son propre appareil** : compte Google habilité dans « Gestion ».
- Un code n'est jamais enregistré en clair, seulement son empreinte (`ct_codes`). C'est e-Control qui vérifie le code ; la base vérifie que le commissaire inscrit existe et que son accès est actif.

Essais du moteur : `node --test tests/moteur.test.js`.
Règles Storage (photos) : `storage-pc-course-20261231.rules`, sur le Drive de la Ligue, à publier dans la console Firebase.
Les règles Firestore sont celles, communes, de la base du PC course (`firestore-pc-course-20261231.rules` au minimum pour les codes, sur le Drive de la Ligue) ; elles se publient dans la console Firebase.
