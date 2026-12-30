/* e-Control — accès à la base Firebase de la Ligue (projet pc-course-1f72d).
   Les saisies faites sans réseau restent sur l'iPad et partent toutes seules au retour du réseau. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, query, where, onSnapshot, writeBatch, arrayUnion, terminate, clearIndexedDbPersistence } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

// Cette clé identifie le projet, elle ne donne aucun droit : l'accès est contrôlé par les règles Firestore.
const app = initializeApp({
  apiKey: 'AIzaSyBYM6TXeceffH_8EhN7Z8OHMqqAzCMFVMI',
  authDomain: 'pc-course-1f72d.firebaseapp.com',
  projectId: 'pc-course-1f72d',
  storageBucket: 'pc-course-1f72d.firebasestorage.app',
  messagingSenderId: '248277916287',
  appId: '1:248277916287:web:65796f0e94ca866dc5bd4a'
}, 'e-control');
const auth = getAuth(app);
const fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
const meta = s => ({ cache: s.metadata.fromCache, attente: s.metadata.hasPendingWrites });
const valeur = v => (v && typeof v === 'object' && '__ajout' in v) ? arrayUnion(v.__ajout) : v;

const Base = {
  demo: false,
  surConnexion(cb) { onAuthStateChanged(auth, u => cb(u ? { uid: u.uid, email: String(u.email || '').toLowerCase(), nom: u.displayName || '' } : null)); },
  connecter() { const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return signInWithPopup(auth, p); },
  // À la déconnexion, la copie locale est effacée : aucun numéro de permis ne reste sur l'iPad.
  async deconnecter() { await signOut(auth); await terminate(fs); await clearIndexedDbPersistence(fs).catch(() => {}); location.reload(); },
  ecoute(chemin, cb, err) { return onSnapshot(doc(fs, chemin), { includeMetadataChanges: true }, s => cb(s.exists() ? { id: s.id, ...s.data() } : null, meta(s)), err || (() => {})); },
  ecouteListe(col, filtre, cb, err) {
    const c = collection(fs, col), q = filtre ? query(c, where(filtre[0], '==', filtre[1])) : c;
    return onSnapshot(q, { includeMetadataChanges: true }, s => cb(s.docs.map(d => ({ id: d.id, ...d.data() })), meta(s)), err || (() => {}));
  },
  // ops : [{ op: 'creer' | 'maj' | 'sup', p: chemin, d: données }] — tout est enregistré, ou rien
  ecrire(ops) {
    const b = writeBatch(fs);
    ops.forEach(o => {
      const r = doc(fs, o.p);
      if (o.op === 'sup') return b.delete(r);
      const d = {}; Object.keys(o.d).forEach(k => { d[k] = valeur(o.d[k]); });
      return o.op === 'maj' ? b.update(r, d) : b.set(r, d);
    });
    return b.commit();
  }
};
window.demarrer(Base);
