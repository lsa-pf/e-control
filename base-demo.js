/* e-Control — base de démonstration (adresse suivie de ?demo, ou de ?demo&ipad pour l'iPad partagé à codes) : tout reste dans cet onglet, pilotes inventés, aucun accès à la Ligue. */
window.BaseDemo = function () {
  const M = window.Moteur, docs = new Map(), abonnes = new Set();
  const copie = x => JSON.parse(JSON.stringify(x));
  const prevenir = () => abonnes.forEach(f => f());
  const images = new Map();
  const Base = {
    demo: true,
    photos: { suivre() {}, envoyer() {}, deposer(ch, b) { images.set(ch, URL.createObjectURL(b)); return Promise.resolve(); }, adresse: ch => images.get(ch) || '', supprimer(ch) { images.delete(ch); return Promise.resolve(); } },
    surConnexion(cb) {
      const ipad = /[?&]ipad\b/.test(location.search);
      Promise.all([['c-hiro-a', '1234'], ['c-mareva-t', '5678']].map(([id, code]) => M.creerCode(code).then(c => docs.set('ct_codes/' + id, c)))).catch(() => {})
        .then(() => cb(ipad ? { uid: 'demo-ipad', email: 'ipad@exemple.pf', nom: 'iPad' } : { uid: 'demo-1', email: 'hiro@exemple.pf', nom: 'Hiro A.' }));
    },
    connecter() { return Promise.resolve(); },
    deconnecter() { location.reload(); },
    ecoute(p, cb) { const f = () => cb(docs.has(p) ? { id: p.split('/').pop(), ...copie(docs.get(p)) } : null, { cache: false, attente: false }); abonnes.add(f); setTimeout(f, 0); return () => abonnes.delete(f); },
    ecouteListe(col, filtre, cb) {
      const f = () => { const r = []; docs.forEach((d, p) => { const i = p.lastIndexOf('/'); if (p.slice(0, i) !== col) return; if (filtre && filtre[0].split('.').reduce((o, k) => (o || {})[k], d) !== filtre[1]) return; r.push({ id: p.slice(i + 1), ...copie(d) }); }); cb(r, { cache: false, attente: false }); };
      abonnes.add(f); setTimeout(f, 0); return () => abonnes.delete(f);
    },
    ecrire(ops) {
      ops.forEach(o => {
        if (o.op === 'sup') return docs.delete(o.p);
        const d = o.op === 'maj' ? docs.get(o.p) || {} : {};
        Object.keys(o.d).forEach(k => { const ks = k.split('.'), fin = ks.pop(); let c = d; ks.forEach(x => { c = c[x] = c[x] || {}; }); const v = o.d[k]; c[fin] = v && typeof v === 'object' && '__ajout' in v ? (c[fin] || []).concat([copie(v.__ajout)]) : copie(v); });
        docs.set(o.p, d);
      });
      setTimeout(prevenir, 0); return Promise.resolve();
    }
  };
  // --- Jeu de démonstration
  const set = (p, d) => docs.set(p, copie(d)), jeu = window.JeuEssai();
  set('ct_habilites/hiro@exemple.pf', { nom: 'Hiro A.', role: 'admin', actif: true });
  set('ct_habilites/mareva@exemple.pf', { nom: 'Mareva T.', role: 'commissaire', actif: true });
  set('ct_habilites/ipad@exemple.pf', { nom: 'iPad de la Ligue', role: 'ipad', actif: true });
  set('ct_commissaires/c-hiro-a', { nom: 'Hiro A.', actif: true }); set('ct_commissaires/c-mareva-t', { nom: 'Mareva T.', actif: true });
  set('ct_reglages/general', { essai: true, permisLevable: true, epreuve: jeu.epreuve.id });
  const { id: epId, ...ep } = jeu.epreuve; set('ct_epreuves/' + epId, ep);
  const H = { uid: 'demo-1', nom: 'Hiro A.' }, T = { uid: 'demo-2', nom: 'Mareva T.' };
  const sig = (qui, at, nd) => ({ svg: 'M120 250L170 120L220 240L280 130L330 230L420 160L520 240L640 150L760 220', lieu: 'Tiarei', date: at.slice(0, 10), at, par: qui, nd: nd || 0 });
  const complet = (e, epv, qui, at, mod) => { const c = M.nouveauControle(epv, e, qui, at, true); M.tousPoints(c.fiche).forEach(p => { if (M.exige(p, e.licence)) c.points[p.id] = { s: 'ok', par: qui.nom, at }; }); c.permis = { s: 'ok', par: qui.nom, at }; if (mod) mod(c); return c; };
  jeu.engages.forEach(e => { const { id, ...d } = e; set('ct_epreuves/' + epId + '/engages/' + id, d); });
  const E = n => jeu.engages.find(e => e.n === String(n)), poser = (e, c) => set('ct_controles/' + M.idControle(c.epreuve.id, e.id, 1), c), J = '2027-03-20T07:';
  [5, 8, 17, 25, 31].forEach((n, i) => poser(E(n), complet(E(n), jeu.epreuve, i % 2 ? T : H, J + (10 + i * 4), c => { c.signatures = [sig(c.ouvertPar, J + (12 + i * 4))]; })));
  poser(E(7), complet(E(7), jeu.epreuve, H, J + '05', c => { c.points.p16 = { s: 'av', note: 'Pneus arrière en limite d’usure' }; c.points.p09 = { s: 'av', note: 'Trousse à outils à fixer' }; c.signatures = [sig(H, J + '09')]; }));
  poser(E(14), complet(E(14), jeu.epreuve, T, J + '20', c => { c.points.p18 = { s: 'av', note: 'Attache de capot gauche à remplacer' }; c.signatures = [sig(T, J + '26')]; }));
  poser(E(21), complet(E(21), jeu.epreuve, T, J + '31', c => { c.points.p07 = { s: 'nc', note: 'Sangle conducteur effilochée', fixe: true, par: T.nom, at: J + '31' }; }));
  poser(E(11), (() => { const c = complet(E(11), jeu.epreuve, T, J + '40'); ['p20', 'p21', 'p22', 'p23', 'p24'].forEach(k => delete c.points[k]); return c; })());
  const e3 = { ...E(3), licence: 'jour' };
  poser(e3, complet(e3, { id: 'demo-taravao', nom: 'Slalom de Taravao', date: '2026-11-14' }, T, '2026-11-14T07:30', c => { c.points.p16 = { s: 'av', note: 'Pneus non identiques sur l’essieu arrière' }; c.signatures = [sig(T, '2026-11-14T07:36')]; }));
  poser(e3, complet(e3, { id: 'demo-papara', nom: 'Slalom de Papara', date: '2026-09-12' }, H, '2026-09-12T07:30', c => { c.points.p09 = { s: 'av', note: 'Objets non fixés dans l’habitacle' }; c.signatures = [sig(H, '2026-09-12T07:38')]; }));
  return Base;
};
// Épreuve et pilotes inventés : utilisés par la démonstration et par « Charger une épreuve d'essai » (Gestion)
window.JeuEssai = function () {
  const L = [
    ['3', 'Teiva', 'Marama', 'Peugeot', '106 XSi', 1587, 0, '158 432 P', 'jour', '2RM'], ['5', 'Hinatea', 'Tetuanui', 'Honda', 'Civic', 1595, 0, '204 117 P', 'annee', '2RM'],
    ['7', 'Rahiti', 'Faatau', 'Renault', 'Clio RS', 1998, 0, '187 905 P', 'annee', '2RM'], ['8', 'Vaihere', 'Tapu', 'Suzuki', 'Swift Sport', 1586, 0, '211 260 P', 'annee', '2RM'],
    ['11', 'Tamatoa', 'Le Gall', 'Toyota', 'Starlet GT', 1331, 1, '096 553 P', 'annee', '2RM'], ['12', 'Heiarii', 'Wong', 'Peugeot', '205 GTI', 1905, 0, '072 388 P', 'jour', '2RM'],
    ['14', 'Manutea', 'Hauata', 'Citroën', 'Saxo VTS', 1587, 0, '165 019 P', 'annee', '2RM'], ['17', 'Poerava', 'Tama', 'Mazda', 'MX-5', 1839, 0, '198 744 P', 'annee', '2RM'],
    ['21', 'Arii', 'Teuira', 'Mitsubishi', 'Lancer Evo', 1997, 1, '143 286 P', 'annee', '4RM'], ['22', 'Nohorai', 'Salmon', 'Renault', 'Twingo RS', 1598, 0, '220 431 P', 'jour', '2RM'],
    ['25', 'Kevin', 'Chang', 'Volkswagen', 'Golf GTI', 1984, 1, '176 902 P', 'annee', '2RM'], ['28', 'Tehei', 'Mai', 'Nissan', 'March', 1240, 0, '215 677 P', 'jour', '2RM'],
    ['31', 'Julien', 'Bernard', 'Subaru', 'Impreza', 1994, 1, '131 540 P', 'annee', '4RM'], ['33', 'Moana', 'Teriierooiterai', 'Toyota', 'Yaris GR', 1618, 1, '224 013 P', 'annee', '4RM'],
    ['', 'Mathieu', 'Lucas', 'Kia', 'Picanto', 998, 0, '219 385 P', 'jour', '2RM']];
  return {
    epreuve: { id: 'essai-tiarei', nom: 'Slalom d’essai de Tiarei', date: '2027-03-20', lieu: 'Tiarei', essai: true },
    engages: L.map((x, i) => ({ id: 'essai-' + (i + 1), n: x[0], prenom: x[1], nom: x[2], licence: x[8], asa: 'ASAT', essai: true, rang: 1,
      vehicule: { marque: x[3], modele: x[4], cylindree: x[5], turbo: !!x[6], immat: x[7], carburant: '', categorie: x[9] },
      permis: { num: 'ESSAI-' + String(1000 + i * 37), date: '20' + String(10 + i % 12) + '-0' + (1 + i % 9) + '-1' + (i % 9), lieu: 'Papeete' } }))
  };
};
