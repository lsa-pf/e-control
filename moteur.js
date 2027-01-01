/* e-Control — moteur : règles du contrôle technique, sans affichage ni base de données.
   Utilisé par app.js dans le navigateur, et par les essais (tests/moteur.test.js) dans Node. */
(function (racine) {
  'use strict';

  // Fiche de contrôle, formulation 2026 (24 points). « licencies » : point non exigé pour un titre de participation.
  // Chaque contrôle garde une copie de sa fiche : une nouvelle formulation ne change pas les passeports déjà ouverts.
  const FICHE_2026 = {
    id: '2026', nom: 'Fiche reformulée de 2026',
    rubriques: [
      { t: 'Pilote', pilote: true, points: [
        { id: 'p01', t: 'Casque homologué FIA, DOT ou CE, avec attaches opérationnelles et de taille adaptée' },
        { id: 'p02', t: 'Au minimum T-shirt ou haut à manches et en coton' },
        { id: 'p03', t: 'Au minimum pantalon en coton' },
        { id: 'p04', t: 'Chaussures fermées' },
        { id: 'p05', t: 'Combinaison homologuée FIA obligatoire (pour les licenciés)', regle: 'licencies' }] },
      { t: 'Sécurité intérieure', points: [
        { id: 'p06', t: 'Siège baquet homologué FIA ou origine, avec fixations conformes aux règles de sécurité' },
        { id: 'p07', t: 'Harnais homologué FIA ou ceinture d’origine, avec fixations conformes et opérationnelles' },
        { id: 'p08', t: 'Panneaux de portières obligatoires à l’avant' },
        { id: 'p09', t: 'Pas d’objets non fixés dans l’habitacle' },
        { id: 'p10', t: 'Extincteur type ABC 2 kg minimum à portée de main du pilote' },
        { id: 'p11', t: 'Si batterie présente, prévoir un bac dédié fermé et lui-même fixé au châssis (sauf batterie sèche)' }] },
      { t: 'Sécurité extérieure', points: [
        { id: 'p12', t: 'Vitres d’origine ou polycarbonate (Macrolon), mais attention le PMMA (plexiglas) est interdit' },
        { id: 'p13', t: 'Pas de partie saillante, pare-chocs obligatoire' },
        { id: 'p14', t: 'Pas de portières en composite, sauf si présence d’un arceau de sécurité avec barre de portière' },
        { id: 'p15', t: 'Mécanisme d’ouverture de portières fonctionnel des 2 côtés, intérieur et extérieur' },
        { id: 'p16', t: 'Pneus en bon état et identiques sur un même essieu' },
        { id: 'p17', t: 'Feux fonctionnels si le véhicule vient par la route' },
        { id: 'p18', t: 'Capot correctement fixé' }] },
      { t: 'Moteur', points: [
        { id: 'p19', t: 'Batterie correctement fixée (qui ne bouge pas)' },
        { id: 'p20', t: 'Attention aux raccordements douteux (électriques, de fluides), présence de fuite' },
        { id: 'p21', t: 'Réservoir essence à isoler de l’habitacle par une paroi métallique' },
        { id: 'p22', t: 'Pas de réservoir maison' },
        { id: 'p23', t: 'Pas d’échappement libre' },
        { id: 'p24', t: 'Vérifier la cylindrée' }] }
    ]
  };

  const sansAccent = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Immatriculation comparée sans espaces, tirets ni points : « 158 432 P » = « 158432-p »
  const normImmat = s => sansAccent(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const slug = s => sansAccent(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const cherche = s => sansAccent(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
  const dateFr = iso => /^\d{4}-\d\d-\d\d/.test(iso || '') ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : (iso || '');
  const nomPilote = e => [e.prenom, e.nom].filter(Boolean).join(' ');
  const idControle = (epId, engId, rang) => epId + '__' + engId + '__' + (rang || 1);

  const tousPoints = fiche => ((fiche && fiche.rubriques) || []).flatMap(r => r.points);
  const exige = (point, licence) => !(point.regle === 'licencies' && licence === 'jour');

  // Sur l'iPad de la Ligue, le compte est commun : c'est le commissaire (com) qui distingue les auteurs, pas le compte (uid)
  const memeAuteur = (a, b) => !!a && !!b && a.uid === b.uid && (a.com || '') === (b.com || '');
  // Code à 4 chiffres : jamais gardé en clair. Seule son empreinte, lente à calculer et propre à chaque commissaire, est enregistrée.
  const codeValide = c => /^\d{4}$/.test(String(c));
  const hexa = o => Array.from(new Uint8Array(o), x => x.toString(16).padStart(2, '0')).join('');
  async function empreinte(code, sel, tours) {
    const o = new TextEncoder(), k = await crypto.subtle.importKey('raw', o.encode(String(code)), 'PBKDF2', false, ['deriveBits']);
    return hexa(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: o.encode(sel), iterations: tours }, k, 256));
  }
  async function creerCode(code) { const sel = hexa(crypto.getRandomValues(new Uint8Array(16))), tours = 200000; return { sel, tours, hash: await empreinte(code, sel, tours) }; }
  const verifierCode = async (code, c) => !!c && codeValide(code) && (await empreinte(code, c.sel, c.tours)) === c.hash;

  // Dernière décision de concertation portant sur un point (« permis » ou identifiant du point)
  function decision(c, cle) {
    const d = (c.decisions || []).filter(x => x.point === cle);
    return d.length ? d[d.length - 1] : null;
  }
  // État en vigueur d'un point : la décision de concertation l'emporte sur la saisie d'origine, qui reste conservée
  function etatPoint(c, id) {
    const d = decision(c, id), p = (c.points || {})[id] || {};
    return { s: d ? d.etat : (p.s || ''), note: d ? d.solution : (p.note || ''), origine: p, decision: d };
  }
  // Permis : ok (présenté et concordant), corrige, absent (bloquant), av (à présenter la prochaine fois), '' (pas vu)
  function etatPermis(c) {
    const d = decision(c, 'permis'), p = c.permis || {};
    // Permis finalement présenté après une concertation : la présentation l'emporte
    return d && !(p.at > d.at) ? d.etat : (p.s || '');
  }

  // Refus de départ saisi par erreur : se corrige sans concertation, tant qu'aucune concertation n'a eu lieu sur ce point.
  // Avant la signature, le point reprend son vrai état ; après, la correction s'ajoute et le pilote signe de nouveau.
  // Dans les deux cas, une trace reste : ce qui avait été saisi, qui a corrigé et quand.
  const refusCorrigeable = (c, cle) => !decision(c, cle) && (cle === 'permis' ? (c.permis || {}).s === 'absent' : ((c.points || {})[cle] || {}).s === 'nc');
  function corrigerRefus(c, cle, etat, note, qui, quand) {
    if (!refusCorrigeable(c, cle) || !['ok', 'av'].includes(etat) || (etat === 'av' && !String(note || '').trim())) return null;
    const texte = etat === 'av' ? String(note).trim() : '';
    if ((c.signatures || []).length) return { decisions: { __ajout: { point: cle, etat, solution: texte || 'Refus saisi par erreur', erreur: true, participants: [qui.nom], par: qui, at: quand } } };
    const o = cle === 'permis' ? c.permis : c.points[cle], trace = { erreurs: { __ajout: { point: cle, note: o.note || '', saisi: o.par || '', saisiAt: o.at || '', par: qui, at: quand } } };
    const p = { s: etat, par: qui.nom, at: quand }; if (texte) p.note = texte;
    trace[cle === 'permis' ? 'permis' : 'points.' + cle] = p;
    return trace;
  }

  // Bilan d'un contrôle : comptes, points bloquants et ce qui manque avant la signature
  function bilan(c) {
    const r = { total: 0, vus: 0, ok: 0, av: 0, nc: 0, na: 0, bloquants: [], aVerifier: [], manque: [], permis: etatPermis(c) };
    if (r.permis === 'absent') r.bloquants.push({ point: 'permis', t: 'Permis de conduire non présenté', note: (c.permis || {}).note || '', par: (c.permis || {}).par, at: (c.permis || {}).at });
    if (r.permis === 'av') r.aVerifier.push({ point: 'permis', t: 'Permis de conduire à présenter', note: decision(c, 'permis').solution });
    if (!r.permis) r.manque.push({ point: 'permis', quoi: 'permis' });
    tousPoints(c.fiche).forEach(p => {
      r.total++;
      if (!exige(p, c.licence)) { r.na++; r.vus++; return; }
      const e = etatPoint(c, p.id);
      if (!e.s) { r.manque.push({ point: p.id, quoi: 'etat' }); return; }
      r.vus++; r[e.s]++;
      if (e.s === 'av') r.aVerifier.push({ point: p.id, t: p.t, note: e.note });
      if (e.s === 'nc') r.bloquants.push({ point: p.id, t: p.t, note: e.note, par: e.origine.par, at: e.origine.at });
      if (e.s !== 'ok' && !String(e.note).trim()) r.manque.push({ point: p.id, quoi: 'remarque' });
      // Un refus de départ doit être enregistré avant la signature : c'est ce qui ouvre la concertation
      else if (e.s === 'nc' && !e.origine.fixe && !e.decision && !(c.signatures || []).length) r.manque.push({ point: p.id, quoi: 'refus' });
    });
    const nd = (c.decisions || []).length, sig = c.signatures || [];
    r.signe = sig.length > 0;
    // Une décision prise après la dernière signature demande une nouvelle signature du pilote
    r.aResigner = r.signe && (sig[sig.length - 1].nd || 0) < nd;
    r.pretASigner = r.manque.length === 0 && (!r.signe || r.aResigner);
    return r;
  }

  // État affiché dans la liste, et transmis au PC course : todo, cours, ok, av, nc
  function etatControle(c) {
    if (!c) return { e: 'todo', av: 0 };
    const b = bilan(c);
    if (b.bloquants.length) return { e: 'nc', av: b.aVerifier.length };
    if (!b.signe || b.aResigner) return { e: 'cours', av: b.aVerifier.length };
    return { e: b.aVerifier.length ? 'av' : 'ok', av: b.aVerifier.length };
  }
  function libelleEtat(c) {
    const x = etatControle(c), pl = x.av + ' à vérifier';
    if (x.e === 'todo') return 'À contrôler';
    if (x.e === 'nc') return 'Non conforme · départ refusé';
    if (x.e === 'cours') return (c.signatures || []).length ? 'À faire signer' : 'En cours · ' + (((c.ouvertPar || {}).nom || '').split(' ')[0] || '?');
    return x.e === 'av' ? 'Contrôlé · ' + pl : 'Contrôlé';
  }
  // Résumé destiné au PC course et au directeur de course : jamais de permis ni d'immatriculation
  function resume(eng, c, quand) {
    const x = etatControle(c);
    return { n: String(eng.n || ''), nom: nomPilote(eng), voiture: [(c || eng).vehicule.marque, (c || eng).vehicule.modele].filter(Boolean).join(' '), etat: x.e, aVerifier: x.av, at: quand };
  }

  function nouveauControle(epreuve, eng, qui, quand, essai, fiche, carburant) {
    const v = Object.assign({ marque: '', modele: '', immat: '', cylindree: '', turbo: false, carburant: '', categorie: '' }, eng.vehicule);
    if (!v.carburant && carburant) v.carburant = carburant;
    return {
      epreuve: { id: epreuve.id, nom: epreuve.nom, date: epreuve.date, lieu: epreuve.lieu || '' },
      engage: eng.id, n: String(eng.n || ''), pilote: nomPilote(eng), licence: eng.licence || '',
      vehicule: v, immatN: normImmat(v.immat), fiche: fiche || FICHE_2026,
      permis: {}, points: {}, decisions: [], signatures: [],
      ouvertPar: { ...qui, at: quand }, creeAt: quand, essai: !!essai
    };
  }
  // Refus de départ enregistré ou concertation tenue : à garder dans l'historique, même sans signature
  const aGarder = c => (c.signatures || []).length > 0 || (c.decisions || []).some(d => !d.erreur) || Object.values(c.points || {}).some(p => p.s === 'nc');
  // Contrôles précédents du même véhicule : à garder, antérieurs à celui-ci, du plus récent au plus ancien
  function precedents(liste, c) {
    return liste.filter(x => x.id !== c.id && aGarder(x) && x.immatN && x.immatN === c.immatN
      && String(x.creeAt) < String(c.creeAt)).sort((a, b) => String(b.creeAt).localeCompare(String(a.creeAt)));
  }
  const ordreNumero = (a, b) => (parseInt(a.n, 10) || 1e9) - (parseInt(b.n, 10) || 1e9) || nomPilote(a).localeCompare(nomPilote(b), 'fr');

  const M = { FICHE_2026, memeAuteur, codeValide, creerCode, verifierCode, normImmat, slug, cherche, dateFr, nomPilote, idControle, tousPoints, exige, decision, etatPoint, etatPermis, bilan, etatControle, libelleEtat, resume, nouveauControle, refusCorrigeable, corrigerRefus, aGarder, precedents, ordreNumero };
  if (typeof module !== 'undefined' && module.exports) module.exports = M; else racine.Moteur = M;
})(typeof window !== 'undefined' ? window : globalThis);
