/* e-Control — accès à la base Firebase de la Ligue (projet pc-course-1f72d).
   Les saisies faites sans réseau restent sur l'iPad et partent toutes seules au retour du réseau. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, query, where, onSnapshot, writeBatch, arrayUnion, terminate, clearIndexedDbPersistence } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { getStorage, ref, uploadBytes, getDownloadURL, deleteObject } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js';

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

// Photos : gardées dans l'iPad (IndexedDB) jusqu'à leur envoi, car Storage n'a pas de file d'attente hors réseau
const stock = getStorage(app); stock.maxUploadRetryTime = 20000;
const NOM_FILE = 'e-control-photos';
const fileLocale = (mode, f) => new Promise((ok, non) => {
  const o = indexedDB.open(NOM_FILE, 1); o.onupgradeneeded = () => o.result.createObjectStore('p'); o.onerror = () => non(o.error);
  o.onsuccess = () => { const t = o.result.transaction('p', mode), r = f(t.objectStore('p')); t.oncomplete = () => { o.result.close(); ok(r && r.result); }; t.onerror = t.onabort = () => { o.result.close(); non(t.error); }; };
});
const adresses = new Map(), demandes = new Map(); let suivi = () => {}, envoiEnCours = false, rappel = 0;
const compter = () => fileLocale('readonly', s => s.count()).then(n => { suivi(n); return n; });
const photos = {
  suivre(cb) { suivi = cb; compter().catch(() => {}); },
  // Le contenu est rangé en octets bruts : certains Safari ne savent pas garder une image telle quelle
  async deposer(ch, blob) { const o = await blob.arrayBuffer(); await fileLocale('readwrite', s => s.put(o, ch)); adresses.set(ch, URL.createObjectURL(blob)); await compter(); photos.envoyer(); },
  async envoyer() {
    if (envoiEnCours || !navigator.onLine) return; envoiEnCours = true; clearTimeout(rappel);
    try {
      for (const ch of await fileLocale('readonly', s => s.getAllKeys())) {
        const o = await fileLocale('readonly', s => s.get(ch)); if (!o) continue;
        try { await uploadBytes(ref(stock, ch), new Blob([o], { type: 'image/jpeg' }), { contentType: 'image/jpeg' }); }
        // Déjà envoyée (réponse perdue lors d'une coupure) : l'écraser est interdit, la retrouver suffit
        catch (e) { await getDownloadURL(ref(stock, ch)); }
        await fileLocale('readwrite', s => s.delete(ch));
      }
    } catch (e) { console.warn('photo en attente', e.code || e); }
    envoiEnCours = false;
    if (await compter().catch(() => 0)) rappel = setTimeout(photos.envoyer, 30000);
  },
  // Adresse de la photo si elle est connue ; sinon la cherche (iPad, puis Ligue) et prévient quand elle arrive. Nouvel essai au plus toutes les 20 s.
  adresse(ch, prevenir) {
    if (adresses.has(ch)) return adresses.get(ch);
    if (Date.now() - (demandes.get(ch) || 0) < 20000) return ''; demandes.set(ch, Date.now());
    fileLocale('readonly', s => s.get(ch)).then(o => o ? URL.createObjectURL(new Blob([o], { type: 'image/jpeg' })) : getDownloadURL(ref(stock, ch))).then(u => { adresses.set(ch, u); prevenir(); }).catch(() => setTimeout(prevenir, 21000));
    return '';
  },
  async supprimer(ch) { adresses.delete(ch); await fileLocale('readwrite', s => s.delete(ch)).catch(() => {}); await deleteObject(ref(stock, ch)).catch(() => {}); compter().catch(() => {}); }
};

const Base = {
  photos,
  demo: false,
  surConnexion(cb) { onAuthStateChanged(auth, u => cb(u ? { uid: u.uid, email: String(u.email || '').toLowerCase(), nom: u.displayName || '' } : null)); },
  connecter() { const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return signInWithPopup(auth, p); },
  // À la déconnexion, la copie locale est effacée : aucun numéro de permis ne reste sur l'iPad.
  async deconnecter(suite) { await signOut(auth); await terminate(fs); await clearIndexedDbPersistence(fs).catch(() => {}); indexedDB.deleteDatabase(NOM_FILE); if (suite) location.replace(suite); else location.reload(); },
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
