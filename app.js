/* e-Control — écrans et actions. Règles du contrôle : moteur.js. Accès à la base : base-firebase.js (ou base-demo.js). */
(function () {
'use strict';
const VERSION_OUTIL = 9; // affichée sous la liste ; la même que dans sw.js et index.html
const M = window.Moteur, $ = s => document.querySelector(s), app = $('#app');
let Base = null;
// S.poste : iPad partagé de la Ligue (compte commun) ; S.moi reste vide tant qu'un commissaire n'a pas tapé son code
const S = { moi: null, poste: null, abonne: false, qui: null, chiffres: '', verifie: false, compte: null, acces: 'attente', filtre: 'tous', q: '', b: {}, form: null, consulte: null, attente: {}, enLigne: navigator.onLine };
const D = { reglages: null, epreuves: [], engages: null, controles: null, habilites: [], commissaires: null, codes: null, reglesAbsentes: false, prec: {} };

// ---------- Outils
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const maintenant = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19); }; // heure locale
const heure = at => String(at || '').slice(11, 16);
const reglages = () => Object.assign({ essai: true, permisLevable: true, epreuve: '' }, D.reglages || {});
const epreuve = () => D.epreuves.find(e => e.id === reglages().epreuve) || null;
const estAdmin = () => S.moi && S.moi.role === 'admin';
const qui = () => S.moi.com ? { uid: S.moi.uid, nom: S.moi.nom, com: S.moi.com } : { uid: S.moi.uid, nom: S.moi.nom };
const engage = id => (D.engages || []).find(e => e.id === id) || null;
const controleDe = e => e && (D.controles || []).find(c => c.id === M.idControle(c.epreuve.id, e.id, e.rang || 1)) || null;
const val = (cle, defaut) => S.b[cle] !== undefined ? S.b[cle] : (defaut == null ? '' : defaut);
const cyl = v => v ? String(v).replace(/\B(?=(\d{3})+$)/g, '\u00a0') + ' cm³' : '—';
const voiture = v => [v.marque, v.modele].filter(Boolean).join(' ') || 'Véhicule à renseigner';
let tMsg = 0;
function message(t, grave) { const m = $('#msg'); m.textContent = t; m.className = 'msg vu' + (grave ? ' grave' : ''); clearTimeout(tMsg); tMsg = setTimeout(() => { m.className = 'msg'; }, grave ? 9000 : 3500); }
// Question avec confirmation, dans la page
function demander(texte, oui, suite) {
  const d = $('#question'); d.innerHTML = `<p>${esc(texte)}</p><div class="actions"><button class="b" id="non">Annuler</button><button class="b bleu" id="oui">${esc(oui)}</button></div>`;
  $('#non').onclick = () => d.close(); $('#oui').onclick = () => { d.close(); suite(); }; d.showModal();
}
// Hors réseau, la promesse n'aboutit qu'au retour du réseau : on n'attend jamais, on signale seulement un refus.
function ecrire(ops) { return Base.ecrire(ops).catch(e => { console.error(e); message(/permission/i.test(e.code || e.message) ? 'La base a refusé cet enregistrement : fiche déjà signée ou habilitation retirée. L’affichage est revenu à l’état enregistré.' : 'Enregistrement impossible : ' + (e.message || e), true); throw e; }); }

// ---------- Navigation (adresse après #, pour que le retour de l'iPad fonctionne)
let memo = []; // page de démonstration autonome : la page affichée est gardée en mémoire
const route = () => window.DEMO ? memo : location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
function aller(...r) { if (window.DEMO) { memo = r; S.b = {}; S.form = null; rendre(); window.scrollTo(0, 0); return; } const h = '#/' + r.map(encodeURIComponent).join('/'); if (location.hash === h) rendre(); else location.hash = h; }
window.addEventListener('hashchange', () => { S.b = {}; S.form = null; rendre(); window.scrollTo(0, 0); });

// ---------- Rendu : jamais pendant un appui ou une frappe, pour ne pas perdre le geste quand l'autre iPad enregistre
let appui = false, sale = false;
const frappe = () => { const a = document.activeElement; return a && app.contains(a) && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/checkbox|radio/.test(a.type)) || a.tagName === 'SELECT'); };
function donneesChangees() { if (appui || frappe()) { sale = true; return; } sale = false; rendre(true); }
const reprendreRendu = () => setTimeout(() => { if (sale && !appui && !frappe()) { sale = false; rendre(true); } }, 80);
document.addEventListener('pointerdown', () => { appui = true; $('#msg').className = 'msg'; }, true);
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { appui = false; reprendreRendu(); }, true));
document.addEventListener('focusout', reprendreRendu, true);
window.addEventListener('online', () => { S.enLigne = true; reseau(); if (S.abonne) Base.photos.envoyer(); });
window.addEventListener('offline', () => { S.enLigne = false; reseau(); });
function reseau() {
  const r = $('#reseau'); if (!r) return;
  const att = Object.values(S.attente).some(Boolean);
  r.className = 'puce ' + (S.enLigne ? (att ? 'p-cours' : 'p-ok') : 'p-av');
  r.textContent = S.enLigne ? (att ? 'Envoi en cours…' : 'Tout est enregistré') : (att ? 'Hors réseau · saisies gardées sur l’iPad' : 'Hors réseau');
}

// ---------- Connexion et abonnements
window.demarrer = function (base) {
  Base = base;
  Base.surConnexion(u => {
    S.compte = u; S.moi = S.poste = null;
    if (!u) { S.acces = 'deconnecte'; rendre(); return; }
    S.acces = 'verif'; rendre();
    let tente = false;
    Base.ecoute('ct_habilites/' + u.email, (h, m) => {
      if (!S.abonne && h && m.attente) return; // habilitation pas encore enregistrée par la base : les lectures seraient refusées
      if (h && h.actif) { const moi = { uid: u.uid, email: u.email, nom: h.nom, role: h.role };
        if (h.role === 'ipad') { if (!S.poste) S.moi = null; S.poste = moi; if (!S.moi) S.acces = 'code'; } else { S.poste = null; S.moi = moi; S.acces = 'ok'; }
        if (S.abonne) abonnerCodes(); // rôle changé pendant que l'appareil est ouvert
        if (!S.abonne) { S.abonne = true; abonner(); Base.photos.suivre(n => { S.attente.p = n > 0; reseau(); }); Base.photos.envoyer(); } donneesChangees(); return; }
      if (!h && m.cache) return; // réponse locale incomplète : attendre la base
      S.moi = S.poste = null;
      // Compte administrateur principal (défini dans les règles) : il s'habilite lui-même à sa première connexion. Refusé à tout autre compte.
      if (!h && !tente) { tente = true; Base.ecrire([{ op: 'creer', p: 'ct_habilites/' + u.email, d: { nom: u.nom || 'Administrateur', role: 'admin', actif: true } }]).catch(() => { S.acces = 'refuse'; rendre(); }); return; }
      S.acces = 'refuse'; rendre();
    }, () => { S.acces = 'refuse'; rendre(); });
  });
};
let abos = [], epSuivie = null;
function abonner() {
  const err = () => message('Lecture de la base refusée : rouvrez la page.', true);
  Base.ecoute('ct_reglages/general', r => { D.reglages = r || {}; suivreEpreuve(); donneesChangees(); }, err);
  Base.ecouteListe('ct_epreuves', null, l => { D.epreuves = l.sort((a, b) => String(b.date).localeCompare(String(a.date))); donneesChangees(); }, err);
  Base.ecouteListe('ct_habilites', null, l => { D.habilites = l.sort((a, b) => a.nom.localeCompare(b.nom, 'fr')); donneesChangees(); }, err);
  // Commissaires à code : noms lus par tous les habilités ; empreintes des codes réservées à l'iPad de la Ligue et à l'administrateur
  Base.ecouteListe('ct_commissaires', null, l => { D.commissaires = l.sort((a, b) => a.nom.localeCompare(b.nom, 'fr')); verifierPoste(); donneesChangees(); }, sansRegles);
  abonnerCodes();
}
const sansRegles = () => { D.reglesAbsentes = true; D.commissaires = D.commissaires || []; D.codes = D.codes || []; donneesChangees(); };
let codesSuivis = false;
function abonnerCodes() {
  if (codesSuivis || !(S.poste || estAdmin())) return; codesSuivis = true;
  Base.ecouteListe('ct_codes', null, l => { D.codes = l; verifierPoste(); donneesChangees(); }, sansRegles);
}

// ---------- iPad partagé : un commissaire touche son nom et tape son code. Tout se fait sur l'iPad, donc aussi sans réseau.
// Le commissaire reste identifié jusqu'à la fin de la journée, même si l'iPad ferme la page ; un code changé ou un accès retiré le déconnecte.
const MEMOIRE = 'e-control-commissaire', ESSAIS = 'e-control-codes-faux';
const memoire = { lire(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, ecrire(k, v) { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch (e) {} } };
const actifs = () => (D.commissaires || []).filter(x => x.actif), codeDe = id => (D.codes || []).find(x => x.id === id);
function identifier(x) { S.moi = { uid: S.poste.uid, email: S.poste.email, nom: x.nom, role: 'commissaire', com: x.id, hash: codeDe(x.id).hash }; S.acces = 'ok'; S.qui = null; S.chiffres = ''; }
function verrouiller() { S.moi = null; S.acces = 'code'; S.qui = null; S.chiffres = ''; S.form = null; S.b = {}; memoire.ecrire(MEMOIRE, null); }
function verifierPoste() {
  if (!S.poste || !D.commissaires || !D.codes) return;
  const ok = (id, hash) => { const x = actifs().find(y => y.id === id), c = codeDe(id); return x && c && c.hash === hash ? x : null; };
  if (S.moi) { const x = ok(S.moi.com, S.moi.hash); if (x) S.moi.nom = x.nom; else { verrouiller(); message('Votre accès ou votre code a changé : identifiez-vous de nouveau.', true); } return; }
  const m = Base.demo ? null : memoire.lire(MEMOIRE), x = m && m.jour === maintenant().slice(0, 10) && ok(m.com, m.hash);
  if (x) identifier(x);
}
// Cinq codes faux de suite : 30 s d'attente, même si la page est rechargée
const attenteCode = () => { const f = memoire.lire(ESSAIS); return f && f.n >= 5 ? Math.min(30, Math.ceil((f.at + 30000 - Date.now()) / 1000)) : 0; };
async function essayerCode() {
  const x = actifs().find(y => y.id === S.qui); if (!x) return;
  S.verifie = true; rendre();
  const bon = await M.verifierCode(S.chiffres, codeDe(x.id)).catch(() => false);
  S.verifie = false; S.chiffres = '';
  if (S.moi || !S.poste || S.qui !== x.id) return rendre();
  if (bon) { memoire.ecrire(ESSAIS, null); identifier(x); if (!Base.demo) memoire.ecrire(MEMOIRE, { com: x.id, hash: S.moi.hash, jour: maintenant().slice(0, 10) }); return rendre(); }
  const f = memoire.lire(ESSAIS), n = (f && f.n < 5 ? f.n : 0) + 1; memoire.ecrire(ESSAIS, { n, at: Date.now() });
  message(n >= 5 ? 'Cinq codes faux : attendez 30 secondes.' : 'Code faux.', true); rendre();
}
function chiffre(c) {
  if (S.moi || !S.poste || !S.qui || S.verifie) return;
  const s = attenteCode(); if (s > 0) return message('Trop de codes faux : attendez encore ' + s + ' s.', true);
  S.chiffres = c === 'eff' ? S.chiffres.slice(0, -1) : (S.chiffres + c).slice(0, 4);
  if (S.chiffres.length === 4) essayerCode(); else rendre();
}
document.addEventListener('keydown', e => { if (/^\d$/.test(e.key)) chiffre(e.key); else if (e.key === 'Backspace') chiffre('eff'); });
function suivreEpreuve() {
  const id = reglages().epreuve; if (id === epSuivie) return;
  epSuivie = id; abos.forEach(f => f()); abos = []; D.engages = D.controles = null; if (!id) return;
  const err = () => message('Lecture de l’épreuve impossible.', true);
  abos.push(Base.ecouteListe('ct_epreuves/' + id + '/engages', null, (l, m) => { D.engages = l.sort(M.ordreNumero); l.forEach(e => historique(M.normImmat((e.vehicule || {}).immat))); /* historiques gardés pour le hors réseau */ S.attente.e = m.attente; reseau(); donneesChangees(); }, err));
  abos.push(Base.ecouteListe('ct_controles', ['epreuve.id', id], (l, m) => { D.controles = l; const nPh = l.reduce((x, c) => x + (c.photos || []).length, 0); if (nPh) Base.photos.envoyer(); S.attente.c = m.attente; reseau(); donneesChangees(); }, err));
}
// Historique du véhicule affiché : chargé une fois par immatriculation
function historique(immatN) {
  if (!immatN) return [];
  if (!D.prec[immatN]) { D.prec[immatN] = []; Base.ecouteListe('ct_controles', ['immatN', immatN], l => { D.prec[immatN] = l; donneesChangees(); }); }
  return D.prec[immatN];
}

// ---------- Écritures d'un contrôle : la fiche et son résumé partent toujours ensemble
const pC = c => 'ct_controles/' + c.id;
function avecMaj(c, d) { // applique localement les changements, pour calculer le nouveau résumé
  const n = JSON.parse(JSON.stringify(c));
  Object.keys(d).forEach(k => { const ks = k.split('.'), fin = ks.pop(); let o = n; ks.forEach(x => { o = o[x] = o[x] || {}; }); const v = d[k]; o[fin] = v && typeof v === 'object' && '__ajout' in v ? (o[fin] || []).concat([v.__ajout]) : v; });
  return n;
}
function majControle(e, c, d, autres) {
  const n = avecMaj(c, d), pE = 'ct_epreuves/' + c.epreuve.id + '/engages/';
  const p = ecrire([{ op: 'maj', p: pC(c), d }, { op: 'creer', p: 'ct_epreuves/' + c.epreuve.id + '/resume/' + e.id, d: M.resume(e, n, maintenant()) }].concat(autres || []));
  // Affichage immédiat, sans attendre la réponse de la base : sinon l'ancien choix réapparaît un instant. En cas de refus, la base renvoie l'état enregistré.
  D.controles = (D.controles || []).map(x => x.id === c.id ? n : x);
  (autres || []).forEach(o => { if (o.op === 'maj' && o.p.startsWith(pE)) D.engages = D.engages.map(x => pE + x.id === o.p ? avecMaj(x, o.d) : x); });
  return p;
}
function creerControle(e, rang, vehicule, reprend) {
  const ep = epreuve(), base = Object.assign({}, e, vehicule ? { vehicule } : {});
  const anc = historique(M.normImmat(base.vehicule.immat)).filter(x => (x.vehicule || {}).carburant).sort((a, b) => String(b.creeAt).localeCompare(String(a.creeAt)))[0];
  const c = M.nouveauControle(ep, base, qui(), maintenant(), reglages().essai, null, anc && anc.vehicule.carburant), id = M.idControle(ep.id, e.id, rang);
  Object.assign(c, reprend || {});
  const ops = [{ op: 'creer', p: 'ct_controles/' + id, d: c }, { op: 'creer', p: 'ct_epreuves/' + ep.id + '/resume/' + e.id, d: M.resume(e, c, maintenant()) }];
  if (vehicule || rang !== (e.rang || 1)) ops.push({ op: 'maj', p: 'ct_epreuves/' + ep.id + '/engages/' + e.id, d: { rang, vehicule: base.vehicule, vehiculeModifie: true } });
  return ecrire(ops);
}
// Fiche ouverte puis quittée sans rien saisir : elle redevient « À contrôler »
function rendreFiche(e, c) {
  if (c && !(c.signatures || []).length && !(c.decisions || []).length && !Object.keys(c.points || {}).length && !(c.permis || {}).s && M.memeAuteur(c.ouvertPar, S.moi) && (e.rang || 1) === 1)
    ecrire([{ op: 'sup', p: pC(c) }, { op: 'sup', p: 'ct_epreuves/' + c.epreuve.id + '/resume/' + e.id }]).catch(() => {});
}
const modifiable = c => !!S.moi && !(c.signatures || []).length && M.memeAuteur(c.ouvertPar, S.moi);

// ---------- Morceaux d'écran
const LOGO = '<span class="logo">e-<b>Control</b></span>';
const FLECHE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const initiales = n => String(n || '?').split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase();
const rubanEssai = () => Base && Base.demo ? '<div class="essai">DÉMONSTRATION · pilotes inventés, rien n’est envoyé à la Ligue ; tout est effacé quand la page est rechargée</div>' : (S.moi && reglages().essai ? '<div class="essai">MODE ESSAI · ces contrôles n’ont pas de valeur et seront effacés</div>' : '');
function enTete(page) {
  return `<header class="tete"><div class="tg">${LOGO}<span class="sous">Contrôle technique · Ligue du sport automobile de Polynésie française</span></div>
  <nav aria-label="Sections">${estAdmin() ? `<button data-a="page" data-p="" class="${page === 'liste' ? 'ici' : ''}">Épreuve</button><button data-a="page" data-p="gestion" class="${page === 'gestion' ? 'ici' : ''}">Gestion</button>` : ''}</nav>
  <button class="compte" data-a="${S.poste ? 'relais' : 'sortir'}" title="${S.poste ? 'Changer de commissaire' : 'Se déconnecter'}"><span>${esc(S.moi.nom)}</span><i>${esc(initiales(S.moi.nom))}</i></button></header>${rubanEssai()}`;
}
const enTeteFiche = (retour, act, titre, droite) => `<header class="tete"><button class="retour" data-a="${act}">${FLECHE}${retour}</button><h1 class="t1">${titre}</h1><span class="droite">${droite}</span></header>${rubanEssai()}`;
const PUCE = { todo: 'p-todo', cours: 'p-cours', ok: 'p-ok', av: 'p-av', nc: 'p-nc' };

// ---------- Écrans
function ecranCode() {
  const x = actifs().find(y => y.id === S.qui), pied = '<button class="lien" data-a="sortirposte">Déconnecter cet iPad d’e-Control</button>';
  if (!D.commissaires || !D.codes) return `<main class="accueil"><div class="carte">${LOGO}<h1>Ouverture…</h1></div></main>`;
  if (x) return `<main class="accueil"><div class="carte code">${LOGO}<h1>${esc(x.nom)}</h1><p>${S.verifie ? 'Vérification…' : 'Tapez votre code à 4 chiffres'}</p>
    <div class="pts" role="status" aria-label="${S.chiffres.length} chiffre(s) sur 4">${[0, 1, 2, 3].map(i => `<i class="${i < S.chiffres.length ? 'mis' : ''}"></i>`).join('')}</div>
    <div class="clavier">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-a="touche" data-c="${n}">${n}</button>`).join('')}<button class="txt" data-a="autrenom">Retour</button><button data-a="touche" data-c="0">0</button><button class="txt" data-a="touche" data-c="eff">Effacer</button></div>
    ${Base.demo ? '<p class="petit">Démonstration : Hiro A. 1234, Mareva T. 5678.</p>' : '<p class="petit">Code oublié : l’administrateur de la Ligue vous en donne un nouveau.</p>'}</div></main>`;
  const l = actifs();
  return `<main class="accueil"><div class="carte code">${LOGO}<h1>Qui contrôle ?</h1>${l.length ? `<p>Touchez votre nom.</p><div class="noms">${l.map(y => `<button class="b grand" data-a="nom" data-id="${esc(y.id)}"><i class="ini">${esc(initiales(y.nom))}</i>${esc(y.nom)}</button>`).join('')}</div>`
    : `<p>${D.reglesAbsentes ? 'Les règles de la base ne sont pas encore à jour : l’administrateur doit les publier, puis rouvrez la page.' : 'Aucun commissaire enregistré. L’administrateur de la Ligue ajoute les noms et les codes dans « Gestion », depuis son propre appareil.'}</p>`}${pied}</div></main>`;
}
function ecranAccueil() {
  if (S.acces === 'code') return ecranCode();
  const t = {
    attente: ['Ouverture…', ''], verif: ['Vérification de votre habilitation…', ''],
    deconnecte: ['Contrôle technique', '<p>Outil réservé aux commissaires techniques habilités par la Ligue.</p><button class="b bleu grand" data-a="entrer">Se connecter avec Google</button><p class="petit"><a href="?demo">Essayer la démonstration, sans compte</a> · <a href="?demo&ipad">la même, côté iPad partagé</a></p>'],
    refuse: ['Compte non habilité', `<p>Le compte <strong>${esc((S.compte || {}).email)}</strong> n’est pas dans la liste des commissaires techniques. Transmettez cette adresse à l’administrateur de la Ligue, puis rouvrez la page.</p><button class="b" data-a="sortir">Changer de compte</button>`]
  }[S.acces];
  return `<main class="accueil"><div class="carte">${LOGO}<h1>${t[0]}</h1>${t[1]}</div></main>`;
}
// Un engagement annulé disparaît de la liste, sauf si un contrôle avait déjà été ouvert
const visibles = () => D.engages.filter(e => !e.annule || controleDe(e));
const LIC = { jour: 'Journée', annee: 'Année' };
function lignes() {
  const q = M.cherche(S.q);
  const l = visibles().map(e => ({ e, c: controleDe(e) })).map(x => ({ ...x, et: M.etatControle(x.c).e }))
    .filter(x => S.filtre === 'tous' || (S.filtre === 'fait' ? /ok|av/.test(x.et) : x.et === S.filtre))
    .filter(x => { const v = (x.c || x.e).vehicule; return !q || M.cherche([x.e.n, x.e.prenom, x.e.nom, x.e.prenom, v.marque, v.modele, v.immat].join(' ')).includes(q); });
  if (!l.length) return '<p class="vide">Aucun véhicule ne correspond.</p>';
  return l.map(({ e, c, et }) => { const v = (c || e).vehicule; return `<button class="ligne" data-a="ouvrir" data-e="${esc(e.id)}"><span class="mono">${esc(e.n) || '—'}</span><span class="pil"><span class="fort coupe">${esc(M.nomPilote(e))}</span><small>${e.annule ? 'Engagement annulé' : LIC[e.licence] ? 'Licence ' + LIC[e.licence].toLowerCase() : 'Licence à préciser'}</small></span><span class="v"><span class="coupe">${esc(voiture(v))}</span><small>${cyl(v.cylindree)}${v.turbo ? ' turbo' : ''}</small></span><span class="mono im">${esc(v.immat)}</span><span class="li">${LIC[e.licence] || '—'}</span><span><em class="puce ${PUCE[et]}">${esc(M.libelleEtat(c))}</em></span></button>`; }).join('');
}
const recus = ep => ep.recuAt ? `<p class="petit">Liste reçue de l’${esc(ep.asa || 'association organisatrice')} le ${M.dateFr(ep.recuAt)} à ${heure(ep.recuAt)}</p>` : '';
function ecranListe() {
  const ep = epreuve();
  if (!ep) return enTete('liste') + `<main class="page"><div class="carte vide"><h2>Aucune épreuve en cours</h2><p>${estAdmin() ? 'Créez ou choisissez l’épreuve dans « Gestion ».' : 'L’administrateur doit d’abord choisir l’épreuve du jour.'}</p>${estAdmin() ? '<button class="b bleu" data-a="page" data-p="gestion">Ouvrir la gestion</button>' : ''}</div></main>`;
  if (!D.engages || !D.controles) return enTete('liste') + '<main class="page"><p class="vide">Chargement de la liste…</p></main>';
  const n = { tous: visibles().length, todo: 0, cours: 0, fait: 0, nc: 0 };
  visibles().forEach(e => { const x = M.etatControle(controleDe(e)).e; n[x === 'ok' || x === 'av' ? 'fait' : x]++; });
  const f = (k, t) => `<button class="filtre ${S.filtre === k ? 'ici' : ''} ${k === 'nc' && n.nc ? 'rouge' : ''}" data-a="filtre" data-f="${k}" aria-pressed="${S.filtre === k}">${t} · ${n[k]}</button>`;
  return enTete('liste') + `<main class="page">
  <div class="titre"><div><div class="sur">Épreuve en cours</div><h1>${esc(ep.nom)} · ${M.dateFr(ep.date)}</h1>${recus(ep)}</div><span id="reseau"></span></div>
  <div class="outils"><input id="q" type="search" aria-label="Rechercher" placeholder="N°, pilote, immatriculation, marque…" value="${esc(S.q)}">${f('tous', 'Tous')}${f('todo', 'À contrôler')}${f('cours', 'En cours')}${f('fait', 'Contrôlés')}${f('nc', 'Non conformes')}<button class="b bleu" data-a="horsliste">+ Véhicule hors liste</button></div>
  ${S.form === 'horsliste' ? formHorsListe() : ''}
  <div class="table"><div class="ligne entete"><span>N°</span><span>Pilote</span><span class="v">Véhicule</span><span class="im">Immat.</span><span class="li">Licence</span><span>Contrôle technique</span></div><div id="lignes">${lignes()}</div></div>
  <p class="petit">Touchez une ligne pour ouvrir le passeport technique. Une fiche ouverte par un commissaire apparaît « En cours » chez l’autre. · Version ${VERSION_OUTIL}</p>
  ${S.poste ? `<div class="finir"><span>Vous passez la main ? Le commissaire suivant touche son nom et tape son code, même sans réseau.</span><button class="b" data-a="relais">Changer de commissaire (${esc(S.moi.nom)})</button></div>`
    : `<div class="finir"><span>Vous avez terminé ? Déconnectez-vous, pour que le commissaire suivant se connecte avec son propre compte.</span><button class="b" data-a="sortir">Me déconnecter (${esc(S.moi.nom)})</button></div>`}</main>`;
}
const champ = (k, t, d, opt) => `<label class="champ ${(opt || {}).large ? 'large' : ''}"><span>${t}</span><input id="f-${k}" data-b="${k}" value="${esc(val(k, d))}" ${(opt || {}).num ? 'inputmode="numeric"' : ''} ${(opt || {}).type ? `type="${opt.type}"` : 'type="text"'} autocomplete="off"></label>`;
const choix = (k, t, l, d) => `<label class="champ"><span>${t}</span><select id="f-${k}" data-b="${k}">${l.map(([v, x]) => `<option value="${esc(v)}" ${String(val(k, d)) === v ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
const CARB = [['', '—'], ['Sans plomb 95', 'Sans plomb 95'], ['Sans plomb 98', 'Sans plomb 98'], ['E85', 'E85'], ['Gazole', 'Gazole'], ['Électrique', 'Électrique'], ['Autre', 'Autre']];
const CATEG = [['', '—'], ['2RM', '2RM'], ['4RM', '4RM'], ['Diesel', 'Diesel'], ['Autres', 'Autres']];
const champsVehicule = v => champ('marque', 'Marque', v.marque) + champ('modele', 'Modèle', v.modele) + champ('immat', 'Immatriculation', v.immat) + champ('cylindree', 'Cylindrée (cm³)', v.cylindree, { num: 1 })
  + choix('turbo', 'Suralimentation', [['non', 'Non'], ['oui', 'Oui']], v.turbo ? 'oui' : 'non') + choix('carburant', 'Carburant', CARB, v.carburant) + choix('categorie', 'Catégorie', CATEG, v.categorie);
const lireVehicule = v => ({ marque: val('marque', v.marque).trim(), modele: val('modele', v.modele).trim(), immat: val('immat', v.immat).trim().toUpperCase(), cylindree: parseInt(String(val('cylindree', v.cylindree)).replace(/\D/g, ''), 10) || '', turbo: val('turbo', v.turbo ? 'oui' : 'non') === 'oui', carburant: val('carburant', v.carburant), categorie: val('categorie', v.categorie) });
const formHorsListe = () => `<div class="carte form"><h2>Véhicule hors liste</h2><p class="petit">Engagé d’une autre association ou imprévu. Le permis se saisit ensuite, dans le passeport.</p><div class="grille">${champ('n', 'N° de course', '', { num: 1 })}${champ('prenom', 'Prénom')}${champ('nom', 'Nom')}${choix('licence', 'Licence', [['', 'À préciser'], ['annee', 'Année'], ['jour', 'Journée (titre de participation)']], '')}${champ('asa', 'Association')}${champsVehicule({})}</div><div class="actions"><button class="b" data-a="fermerform">Annuler</button><button class="b bleu" data-a="ajouter">Ajouter et contrôler</button></div></div>`;

function blocPermis(e, c, edit) {
  const p = e.permis || {}, k = e.permisCorrige, a = k || p, s = (c.permis || {}).s || '', d = M.decision(c, 'permis'), connu = !!p.num;
  // Relevé en cours : seul le bouton du milieu est allumé, l'ancien choix ne s'affiche plus tant qu'on n'a ni enregistré ni annulé
  const saisie = S.form === 'permis' && edit, vu = saisie ? 'corrige' : s;
  const bt = (v, t, cl) => `<button class="et ${vu === v ? cl : ''}" data-a="permis" data-s="${v}" aria-pressed="${vu === v}" ${edit ? '' : 'disabled'}>${t}</button>`;
  const info = (t, v) => `<div><span class="lib">${t}</span><b>${esc(v) || '—'}</b></div>`;
  return `<section class="carte permis ${!d && vu === 'absent' ? 'fnc' : ''}" id="permis"><div class="ph"><h2>Permis de conduire</h2><span>${connu ? 'Comparer l’original présenté par le pilote aux données de l’engagement' : 'Aucun numéro transmis : à relever sur l’original'}</span></div>
  <div class="pg">${info('Numéro', a.num)}${info('Délivré le', M.dateFr(a.date))}${info('À', a.lieu)}<div class="ets">${connu ? bt('ok', 'Présenté et concordant', 'e-ok') : ''}${bt('corrige', vu === 'corrige' && !saisie ? (connu ? 'Présenté et corrigé' : 'Présenté et relevé') : connu ? 'Présenté, à corriger' : 'Présenté, à saisir', saisie ? 'e-sel' : 'e-ok')}${bt('absent', 'Non présenté', 'e-nc')}</div></div>
  ${k && connu ? `<p class="petit">Corrigé par ${esc(k.par)} à ${heure(k.at)} · à l’engagement : ${esc(p.num)}, ${M.dateFr(p.date)}, ${esc(p.lieu)}</p>` : ''}
  ${saisie ? `<div class="form"><div class="grille">${champ('pnum', 'Numéro lu sur l’original', a.num)}${champ('pdate', 'Délivré le', a.date, { type: 'date' })}${champ('plieu', 'À', a.lieu)}</div><div class="actions"><button class="b" data-a="fermerform">Annuler</button><button class="b bleu" data-a="permisok">Enregistrer le permis</button></div></div>` : ''}
  ${saisie ? '' : zoneBlocage(e, c, 'permis', s === 'absent')}</section>`;
}
// Sous un point bloquant : la décision prise, ou l'accès à la concertation
function zoneBlocage(e, c, cle, bloque) {
  const d = M.decision(c, cle), leve = d && !/nc|absent/.test(d.etat);
  const txt = d ? (d.erreur ? `<p class="decis leve"><b>Refus saisi par erreur, corrigé</b>${d.solution === 'Refus saisi par erreur' ? '' : ' · ' + esc(d.solution)}<br><span>${esc(d.par.nom)} · ${heure(d.at)}</span></p>`
    : `<p class="decis ${leve ? 'leve' : ''}"><b>${leve ? 'Départ autorisé en concertation' : 'Refus maintenu en concertation'}</b> · ${esc(d.solution)}<br><span>${esc(d.participants.join(', '))} · ${heure(d.at)}</span></p>`) : '';
  if (!bloque || leve) return txt;
  const signe = (c.signatures || []).length > 0, peut = M.refusCorrigeable(c, cle) && (signe || (modifiable(c) && cle !== 'permis'));
  if (S.form === 'erreur-' + cle && peut) return txt + formErreur(c, cle);
  const err = peut ? `<button class="b" data-a="erreur" data-p="${cle}">Saisi par erreur : corriger</button>` : '';
  if (cle === 'permis' && !reglages().permisLevable) return txt + '<p class="petit rouge"><b>Départ refusé</b> tant que le permis n’est pas présenté.</p>' + err;
  return txt + `<div class="actions g"><button class="b rougeb" data-a="concerter" data-p="${cle}">Départ refusé · ouvrir la concertation</button>${err}</div>`;
}
function formErreur(c, cle) {
  const permis = cle === 'permis', et = val('eet', ''), o = permis ? {} : (c.points || {})[cle] || {};
  const bt = (k, x, cl) => `<button class="et ${et === k ? cl : ''}" data-a="eet" data-s="${k}" aria-pressed="${et === k}">${x}</button>`;
  return `<div class="form"><b>${permis ? 'Le permis avait bien été présenté ?' : 'Quel est le véritable état de ce point ?'}</b><p class="petit">Seulement si le refus a été touché par erreur. Pour un vrai défaut réparé depuis, passez par la concertation. La correction reste notée à votre nom${(c.signatures || []).length ? ', et le pilote signe de nouveau' : ''}.</p>
  <div class="ets">${bt('ok', permis ? 'Oui, présenté' : 'Contrôlé', 'e-ok')}${permis ? '' : bt('av', 'À vérifier la prochaine fois', 'e-av')}</div>
  ${et === 'av' ? `<label class="champ"><span>Remarque (obligatoire)</span><textarea id="f-enote" data-b="enote" rows="2">${esc(val('enote', o.note))}</textarea></label>` : ''}
  <div class="actions"><button class="b" data-a="fermerform">Annuler</button><button class="b bleu" data-a="erreurok" data-p="${cle}">Corriger</button></div></div>`;
}
// Trace d'un refus corrigé avant la signature
const traceErreur = (c, cle) => (c.erreurs || []).filter(x => x.point === cle).map(x => `<div class="petit">Refus saisi par erreur${x.note ? ' (« ' + esc(x.note) + ' »)' : ''}, corrigé par ${esc(x.par.nom)} à ${heure(x.at)}</div>`).join('');
// Photos d'un point : vignettes, et ajout tant que le passeport n'est pas signé
const cheminPhoto = (c, x) => 'ct_photos/' + c.id + '/' + x.id + '.jpg';
function photosPoint(c, cle, edit) {
  const l = (c.photos || []).filter(x => x.point === cle);
  if (!l.length && !edit) return '';
  return `<div class="photos">${l.map(x => `<button class="vign" data-a="voirphoto" data-c="${esc(c.id)}" data-id="${esc(x.id)}" aria-label="Agrandir la photo">${vignette(cheminPhoto(c, x))}</button>`).join('')}${edit && l.length < 3 ? `<button class="b" data-a="photo" data-p="${cle}">+ Photo</button>` : ''}</div>`;
}
const vignette = ch => { const u = Base.photos.adresse(ch, donneesChangees); return u ? `<img src="${esc(u)}" alt="">` : '<span>Photo en cours d’envoi</span>'; };
function ecranFiche(e) {
  const c = controleDe(e);
  if (!c) return enTeteFiche('Liste de l’épreuve', 'liste', 'Passeport technique', '') + '<main class="page"><p class="vide">Ouverture de la fiche…</p></main>';
  const b = M.bilan(c), edit = modifiable(c), v = c.vehicule, ep = c.epreuve, prec = M.precedents(historique(c.immatN), c).slice(0, 2);
  const autre = !b.signe && !edit;
  const info = (t, x) => `<div><span class="lib">${t}</span><b>${esc(x) || '—'}</b></div>`;
  const hp = (x, id) => { if (!x) return '<span class="h">—</span>'; const q = M.etatPoint(x, id); return q.s === 'ok' ? '<span class="h ok" title="Contrôlé">✓</span>' : q.s ? `<span class="h av" title="${esc(q.note)}">${q.s === 'nc' ? 'Non conf.' : 'À vérifier'}</span>` : '<span class="h">—</span>'; };
  const pt = (p, i) => {
    const x = M.etatPoint(c, p.id), o = x.origine, s = o.s || '', exige = M.exige(p, c.licence), verrou = !edit || (s === 'nc' && o.fixe) || !!x.decision;
    const bt = (k, t, cl) => `<button class="et ${s === k ? cl : ''}" data-a="etat" data-p="${p.id}" data-s="${k}" aria-pressed="${s === k}" ${verrou ? 'disabled' : ''}>${t}</button>`;
    const saisie = (s === 'av' || s === 'nc') && !verrou;
    const rappels = prec.map(y => [y, M.etatPoint(y, p.id)]).filter(z => z[1].s && z[1].s !== 'ok');
    return `<div class="point ${exige ? (x.s === 'nc' ? 'fnc' : x.s === 'av' ? 'fav' : '') : 'fna'}" id="${p.id}"><span class="mono num">${i}</span>
    <div class="tx"><div>${esc(p.t)}</div>${rappels.map(z => `<div class="rappel">${M.dateFr(z[0].epreuve.date)} : ${esc(z[1].note)}</div>${photosPoint(z[0], p.id)}`).join('')}${o.note && !saisie ? `<div class="note ${s}">Remarque : ${esc(o.note)}</div>` : ''}${traceErreur(c, p.id)}</div>
    ${exige ? `<div class="ets">${bt('ok', 'Contrôlé', 'e-ok')}${bt('av', 'À vérifier', 'e-av')}${bt('nc', 'Non conforme', 'e-nc')}</div>` : '<div class="na">Non exigée : titre de participation</div>'}
    ${hp(prec[0], p.id)}${hp(prec[1], p.id)}
    ${saisie ? `<div class="rem"><label for="r-${p.id}">Remarque (obligatoire)</label><textarea id="r-${p.id}" rows="2" data-b="r-${p.id}" data-note="${p.id}" placeholder="${s === 'nc' ? 'Ce qui interdit le départ' : 'Ce qui est à corriger pour la prochaine fois'}">${esc(val('r-' + p.id, o.note))}</textarea>${s === 'nc' ? `<button class="b rougeb" data-a="fixer" data-p="${p.id}">Enregistrer le refus de départ</button><span class="petit">Une fois enregistré, il se lève en concertation.</span>` : ''}</div>` : ''}
    ${s === 'nc' && (o.fixe || x.decision || b.signe) ? `<div class="rem">${zoneBlocage(e, c, p.id, true)}</div>` : ''}${s === 'av' || s === 'nc' ? `<div class="rem">${photosPoint(c, p.id, edit)}</div>` : ''}</div>`;
  };
  let i = 0;
  const etat = M.etatControle(c);
  return enTeteFiche('Liste de l’épreuve', 'liste', 'Passeport technique', `${esc(ep.nom)} · ${M.dateFr(ep.date)} · <b>${esc(S.moi.nom)}</b>`) + `<main class="page fiche">
  ${autre ? `<div class="avis">Fiche ouverte par <b>${esc(c.ouvertPar.nom)}</b> à ${heure(c.ouvertPar.at)}. Vous la consultez sans pouvoir la modifier.<button class="b bleu" data-a="reprendre">Reprendre cette fiche</button></div>` : ''}
  ${b.signe ? `<div class="avis ${etat.e === 'nc' ? 'anc' : b.aResigner ? '' : 'aok'}">${etat.e === 'nc' ? '<b>Départ refusé.</b> Passeport signé : un point bloquant se lève en concertation.' : b.aResigner ? '<b>Nouvelle signature du pilote attendue</b> : une décision a été ajoutée au passeport.' : `Passeport signé à ${heure(c.signatures[c.signatures.length - 1].at)}. Il n’est plus modifiable.`}</div>` : ''}
  <section class="carte ident"><div class="qui"><span class="gros">${esc(e.n) || '—'}</span><div><h1>${esc(M.nomPilote(e))}</h1><span>${c.licence === 'jour' ? 'Titre de participation (licence à la journée)' : c.licence === 'annee' ? 'Licence à l’année' : 'Licence à préciser'}${e.asa ? ' · ' + esc(e.asa) : ''}${e.horsListe ? ' · hors liste' : ''}${e.annule ? ' · <b class="rouge">engagement annulé</b>' : ''}</span></div></div>
  <div class="actions">${edit ? '<button class="b" data-a="formv" data-f="autre">Changer de véhicule</button><button class="b" data-a="formv" data-f="infos">Modifier les informations</button>' : b.signe ? '<button class="b" data-a="formv" data-f="autre">Contrôler un autre véhicule</button>' : ''}</div>
  <div class="infos">${info('Immatriculation', v.immat)}${info('Marque', v.marque)}${info('Modèle', v.modele)}${info('Cylindrée', v.cylindree ? cyl(v.cylindree) : '')}${info('Suralimentation', v.turbo ? 'Oui' : 'Non')}${info('Carburant', v.carburant)}${info('Catégorie', v.categorie)}${info('Contrôles précédents', String(M.precedents(historique(c.immatN), c).length))}</div>
  ${S.form === 'infos' || S.form === 'autre' ? `<div class="form"><h2>${S.form === 'autre' ? 'Nouveau véhicule' : 'Corriger les informations'}</h2>${S.form === 'autre' ? `<p class="petit">${b.signe ? 'Le passeport signé est conservé ; un nouveau contrôle complet est ouvert.' : 'Les points déjà saisis sur la voiture seront remis à zéro. L’équipement du pilote et le permis sont gardés.'}</p>` : ''}<div class="grille">${S.form === 'infos' ? choix('licence', 'Licence', [['', 'À préciser'], ['annee', 'Année'], ['jour', 'Journée (titre de participation)']], c.licence) : ''}${champsVehicule(S.form === 'infos' ? v : {})}</div><div class="actions"><button class="b" data-a="fermerform">Annuler</button><button class="b bleu" data-a="vehiculeok">Enregistrer</button></div></div>` : ''}</section>
  ${blocPermis(e, c, edit)}
  <section class="carte points"><div class="point ph0"><span></span><span class="lib">Point de contrôle</span><span class="lib bleu">Aujourd’hui</span><span class="lib h">${prec[0] ? 'Précédent<br>' + M.dateFr(prec[0].epreuve.date) : ''}</span><span class="lib h">${prec[1] ? 'Précédent<br>' + M.dateFr(prec[1].epreuve.date) : ''}</span></div>
  ${c.fiche.rubriques.map(r => `<h2>${esc(r.t)}</h2>${r.points.map(p => pt(p, ++i)).join('')}`).join('')}</section>
  <div class="bas"><div class="av1"><div><b>${S.form === 'permis' && edit ? 'Permis à enregistrer' : b.permis ? (b.permis === 'absent' ? 'Permis non présenté' : 'Permis vu') : 'Permis à voir'} · ${b.vus} / ${b.total} points vus</b> · ${b.av} à vérifier · ${b.nc} non conforme${b.nc > 1 ? 's' : ''}${b.na ? ' · ' + b.na + ' non exigé' : ''}</div><div class="jauge"><i style="width:${Math.round((b.vus + (b.permis ? 1 : 0)) / (b.total + 1) * 100)}%"></i></div></div>
  ${b.manque.length && edit ? `<button class="b sombre" data-a="manque">Voir ce qui manque (${b.manque.length})</button>` : ''}
  ${!b.signe || b.aResigner ? `<button class="b cyan" data-a="signer" ${b.pretASigner && (edit || b.signe) && S.form !== 'permis' ? '' : 'disabled'}>Passer à la signature du pilote</button>` : ''}</div></main>`;
}
function ecranConcertation(e, cle) {
  const c = controleDe(e); if (!c) return ecranFiche(e);
  const permis = cle === 'permis', b = M.bilan(c).bloquants.find(x => x.point === cle);
  const t = enTeteFiche('Retour au passeport', 'fiche', 'Concertation', `N° ${esc(e.n) || '—'} · ${esc(M.nomPilote(e))} · ${esc(voiture(c.vehicule))}`);
  if (!b || (permis && !reglages().permisLevable)) return t + '<main class="page"><div class="carte vide"><p>Ce point ne bloque plus le départ, ou ne peut pas être levé.</p></div></main>';
  // Un commissaire peut avoir à la fois un code et un compte Google : son nom n'apparaît qu'une fois
  const noms = [...new Map(D.habilites.filter(h => h.actif && h.role !== 'ipad').concat(actifs()).map(h => [h.nom, h])).values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr')), et = val('etat', '');
  const part = (id, n, r) => `<label class="part"><input type="checkbox" data-part="${esc(n)}" ${(S.b.part || [S.moi.nom]).includes(n) ? 'checked' : ''}>${esc(n)} <span>${r}</span></label>`;
  const bt = (k, x, cl) => `<button class="et ${et === k ? cl : ''}" data-a="cetat" data-s="${k}" aria-pressed="${et === k}">${x}</button>`;
  return t + `<main class="page deux"><section class="carte col"><div class="sur">Point bloquant</div><div class="bloc"><div class="sur rouge">${permis ? 'Permis non présenté' : 'Non conforme'} · départ refusé</div><b>${esc(b.t)}</b>${b.note ? `<div class="rouge">Remarque : ${esc(b.note)}</div>` : ''}<span class="petit">${esc(b.par)} · ${heure(b.at)}</span></div>
  <p>Les commissaires techniques se concertent, avec le directeur de course si besoin, pour chercher une solution qui permette le départ. Tant qu’aucun accord n’est enregistré, le départ reste refusé.</p><p class="petit bas2">La remarque d’origine reste dans l’historique du véhicule. Après la décision, le pilote signe${M.bilan(c).signe ? ' de nouveau' : ''}.</p></section>
  <section class="carte col"><fieldset><legend class="sur">Ont pris part à la décision</legend>${noms.map(h => part(h.id, h.nom, 'commissaire technique')).join('')}${part('dc', 'Directeur de course', 'si consulté')}</fieldset>
  <div><div class="sur">Le point devient</div><div class="ets">${bt('ok', permis ? 'Présenté depuis' : 'Contrôlé', 'e-ok')}${bt('av', permis ? 'À présenter la prochaine fois' : 'À vérifier la prochaine fois', 'e-av')}</div></div>
  <label class="champ pousse"><span>Solution retenue (obligatoire)</span><textarea id="f-sol" data-b="sol" rows="5">${esc(val('sol'))}</textarea></label>
  <div class="actions"><button class="b rougec" data-a="maintenir">Maintenir le refus</button><button class="b bleu plein" data-a="autoriser">Autoriser le départ et faire signer</button></div></section></main>`;
}
function ecranSignature(e) {
  const c = controleDe(e); if (!c) return ecranFiche(e);
  const b = M.bilan(c), k = (n, t, cl) => `<div class="cpt ${cl}"><b>${n}</b><span>${t}</span></div>`;
  const rem = (l, cl) => l.map(x => `<div class="${cl}"><b>${esc(x.t)}</b><div>Remarque : ${esc(x.note) || '—'}</div></div>`).join('');
  return enTeteFiche('Retour au passeport', 'fiche', 'Signature du pilote', `N° ${esc(e.n) || '—'} · ${esc(M.nomPilote(e))} · ${esc(voiture(c.vehicule))}`) + `<main class="page deux"><section class="carte col"><div class="sur">Résultat du contrôle</div><div class="cpts">${k(b.ok, 'contrôlés', 'p-ok')}${k(b.av, 'à vérifier', 'p-av')}${k(b.nc, 'non conforme', 'p-nc')}${k(b.na, 'non exigé', 'p-todo')}</div>
  <p class="petit">Permis de conduire : <b>${{ ok: 'présenté et concordant', corrige: 'présenté, relevé par le commissaire', absent: 'non présenté', av: 'à présenter la prochaine fois' }[b.permis] || '—'}</b></p>
  ${b.bloquants.length ? '<div class="sur rouge">Départ refusé</div>' + rem(b.bloquants, 'bloc') : ''}${b.aVerifier.length ? '<div class="sur">À faire évoluer pour la prochaine épreuve</div>' + rem(b.aVerifier, 'bav') : ''}
  <p>Les points « À vérifier » n’empêchent pas le départ : ils sont à corriger pour la prochaine fois. Un point « Non conforme » interdit le départ tant que les commissaires ne l’ont pas levé en concertation.</p><p class="petit bas2">Contrôle réalisé par ${esc(c.ouvertPar.nom)}, commissaire technique</p></section>
  <section class="carte col"><div class="sur">Le pilote atteste avoir pris connaissance des remarques</div><div class="grille g2">${champ('lieu', 'Fait à', c.epreuve.lieu)}<label class="champ"><span>Le</span><input value="${M.dateFr(maintenant())}" readonly></label></div>
  <div class="lab">Signature du pilote, « lu et approuvé »</div><div class="cadre"><canvas id="sig" aria-label="Zone de signature"></canvas><span id="aide">Signez au doigt dans le cadre</span></div>
  <div class="actions"><button class="b" data-a="effacer">Effacer</button><button class="b bleu plein" data-a="valider">Valider le contrôle</button></div></section></main>`;
}
const ROLES = [['ipad', 'iPad partagé (codes)'], ['commissaire', 'Commissaire'], ['admin', 'Administrateur']];
const formHabilite = h => `<div class="form"><b>${esc(h.id)}</b><div class="grille g2">${champ('hnom', 'Nom affiché', h.nom)}${choix('hrole', 'Rôle', ROLES, h.role)}</div><div class="actions"><button class="b" data-a="fermerform">Annuler</button><button class="b bleu" data-a="majhabil" data-id="${esc(h.id)}">Enregistrer</button></div></div>`;
const formCommissaire = h => `<div class="form"><div class="grille g2">${champ('cnom', 'Nom affiché', h ? h.nom : '')}${champ('ccode', h ? 'Nouveau code (vide : inchangé)' : 'Code à 4 chiffres', '', { num: 1 })}</div><div class="actions"><button class="b" data-a="fermerform">Annuler</button><button class="b bleu" data-a="comok" data-id="${h ? esc(h.id) : ''}">Enregistrer</button></div></div>`;
function ecranGestion() {
  const r = reglages();
  return enTete('gestion') + `<main class="page deux"><div class="pile"><section class="carte col"><h2>Épreuve du jour</h2>
  ${D.epreuves.map(e => `<div class="rang"><div><b>${esc(e.nom)}</b><span>${M.dateFr(e.date)} · ${esc(e.lieu)}${e.essai ? ' · essai' : ''}${e.recuAt ? ' · liste reçue de l’' + esc(e.asa || 'association') : ''}</span></div>${e.id === r.epreuve ? '<em class="puce p-ok">En cours</em>' : `<button class="b" data-a="choisir" data-id="${esc(e.id)}">Choisir</button>`}</div>`).join('') || '<p class="petit">Aucune épreuve enregistrée.</p>'}
  ${S.form === 'epreuve' ? `<div class="form"><div class="grille g2">${champ('enom', 'Nom', '', { large: 1 })}${champ('edate', 'Date', '', { type: 'date' })}${champ('elieu', 'Lieu')}</div><div class="actions"><button class="b" data-a="fermerform">Annuler</button><button class="b bleu" data-a="creerepreuve">Créer et choisir</button></div></div>` : `<div class="actions g"><button class="b bleu" data-a="formu" data-f="epreuve">+ Nouvelle épreuve</button><button class="b" data-a="charger">Charger une épreuve d’essai</button></div>`}
  <p class="petit">Une épreuve engagée en ligne par l’ASAT arrive ici avec sa liste, dès que l’association a activé l’envoi : il reste à la choisir. Les autres véhicules s’ajoutent avec « + Véhicule hors liste ».</p></section>
  <section class="carte col"><h2>Fonctionnement</h2>
  <label class="part"><input type="checkbox" data-reg="essai" ${r.essai ? 'checked' : ''}>Mode essai <span>les contrôles sont marqués « essai » et effaçables</span></label>
  <label class="part"><input type="checkbox" data-reg="permisLevable" ${r.permisLevable ? 'checked' : ''}>Permis non présenté : oubli de bonne foi examiné en concertation <span>décoché : le départ reste refusé tant que le permis n’est pas présenté</span></label>
  <button class="b rougec" data-a="purger">Effacer les essais de l’épreuve en cours</button></section></div>
  <section class="carte col"><h2>Commissaires, par code</h2>
  ${D.reglesAbsentes ? '<p class="petit rouge"><b>Règles Firestore à publier</b> : sans elles, les noms et les codes ne peuvent pas être enregistrés. Publiez-les, puis rouvrez la page.</p>' : ''}
  ${(D.commissaires || []).map(h => S.form === 'com-' + h.id ? formCommissaire(h) : `<div class="rang ${h.actif ? '' : 'gris'}"><i class="ini">${esc(initiales(h.nom))}</i><div><b>${esc(h.nom)}</b><span>${h.actif ? (codeDe(h.id) ? 'Code enregistré' : 'Sans code') : 'Accès retiré'}</span></div><button class="b" data-a="formu" data-f="com-${esc(h.id)}">Nom ou code</button><button class="b" data-a="comactif" data-id="${esc(h.id)}">${h.actif ? 'Retirer' : 'Rétablir'}</button></div>`).join('') || '<p class="petit">Aucun commissaire enregistré.</p>'}
  ${S.form === 'com-' ? formCommissaire(null) : '<div class="actions g"><button class="b bleu" data-a="formu" data-f="com-">+ Ajouter un commissaire</button></div>'}
  <p class="petit">Sur un iPad partagé, chaque commissaire touche son nom et tape son code : son nom figure sur les passeports. Un code n’est jamais affiché ni gardé en clair : s’il est oublié, donnez-en un nouveau.</p>
  <h2>Comptes Google habilités</h2>
  ${D.habilites.map(h => S.form === 'hab-' + h.id ? formHabilite(h) : `<div class="rang ${h.actif ? '' : 'gris'}"><i class="ini">${esc(initiales(h.nom))}</i><div><b>${esc(h.nom)}</b><span>${esc(h.id)}</span></div><em class="puce p-todo">${h.actif ? ({ admin: 'Administrateur', ipad: 'iPad partagé' }[h.role] || 'Commissaire') : 'Retiré'}</em>${h.id === S.moi.email ? '' : `<button class="b" data-a="formu" data-f="hab-${esc(h.id)}">Nom ou rôle</button><button class="b" data-a="habil" data-id="${esc(h.id)}">${h.actif ? 'Retirer' : 'Rétablir'}</button>`}</div>`).join('')}
  ${S.form === 'habil' ? `<div class="form"><div class="grille g2">${champ('hmail', 'Adresse du compte Google', '', { large: 1, type: 'email' })}${champ('hnom', 'Nom affiché')}${choix('hrole', 'Rôle', ROLES, 'ipad')}</div><div class="actions"><button class="b" data-a="fermerform">Annuler</button><button class="b bleu" data-a="ajouthabil">Enregistrer</button></div></div>` : '<div class="actions g"><button class="b bleu" data-a="formu" data-f="habil">+ Ajouter</button></div>'}
  <p class="petit">Les habilitations sont décidées par le bureau de la Ligue ; l’administrateur les applique ici. Un iPad partagé reste connecté avec le compte Google de l’association à qui il appartient, sans accès à cette page : les commissaires s’y identifient par leur code. Un commissaire peut aussi être habilité avec son compte Google, sur son propre appareil. Seuls les commissaires habilités voient les numéros de permis.</p>
  <h2>Modèle de fiche</h2><p class="petit">${esc(M.FICHE_2026.nom)}, ${M.tousPoints(M.FICHE_2026).length} points. Chaque passeport garde sa formulation. La modification du modèle ici est prévue à l’étape suivante.</p></section></main>`;
}

let ecranSig = '';
function rendre(parDonnees) {
  let h = '', r = route();
  if (!S.moi) h = ecranAccueil();
  else if (r[0] === 'gestion' && estAdmin()) h = ecranGestion();
  else if (r[0] === 'fiche' && D.engages && D.controles) {
    const e = engage(r[1]);
    if (!e) h = ecranListe();
    else if (r[2] === 'signature') { // ne jamais redessiner pendant la signature
      const c = controleDe(e), k = c && c.id + '|' + JSON.stringify([c.points, c.decisions, c.permis]);
      if (parDonnees && ecranSig === k && $('#sig')) return; h = ecranSignature(e); ecranSig = k;
    } else h = r[2] === 'concertation' ? ecranConcertation(e, r[3]) : ecranFiche(e);
  } else h = ecranListe();
  const y = window.scrollY, f = document.activeElement && document.activeElement.id, pos = f && document.activeElement.selectionStart;
  app.innerHTML = h; window.scrollTo(0, y);
  if (f && $('#' + CSS.escape(f)) && /^(q|f-|r-)/.test(f)) { const el = $('#' + CSS.escape(f)); el.focus({ preventScroll: true }); try { el.setSelectionRange(pos, pos); } catch (x) {} }
  reseau(); if ($('#sig')) prepareSignature();
}

// ---------- Signature au doigt : gardée en tracé (quelques ko), pas en image
// Les points sont notés dans le repère du cadre où le pilote a commencé (refSig). Si l'iPad tourne, la signature
// est redessinée à l'échelle du nouveau cadre, sans déformation et sans rétrécir d'une rotation à l'autre.
let traits = [], trait = null, refSig = null, vueSig = null;
function prepareSignature(garder) {
  const cv = $('#sig'), r = cv.getBoundingClientRect(), z = window.devicePixelRatio || 1;
  if (garder) { if (trait && trait.length > 1) traits.push(trait); } else { traits = []; refSig = [r.width, r.height]; }
  trait = null; cv.width = r.width * z; cv.height = r.height * z;
  const k = Math.min(r.width / refSig[0], r.height / refSig[1]), dx = (r.width - refSig[0] * k) / 2, dy = (r.height - refSig[1] * k) / 2;
  vueSig = { l: r.width, h: r.height, k, dx, dy };
  const g = cv.getContext('2d'); g.setTransform(z * k, 0, 0, z * k, z * dx, z * dy); g.lineWidth = 2.8 / k; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#0E1B2C';
  traits.forEach(t => { g.beginPath(); t.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.stroke(); });
  suiviSig.disconnect(); suiviSig.observe(cv);
  const pt = ev => { const b = cv.getBoundingClientRect(); return [(ev.clientX - b.left - dx) / k, (ev.clientY - b.top - dy) / k]; };
  cv.onpointerdown = ev => { ev.preventDefault(); if (trait) return; try { cv.setPointerCapture(ev.pointerId); } catch (x) {} trait = [pt(ev)]; trait.id = ev.pointerId; $('#aide').hidden = true; };
  cv.onpointermove = ev => { if (!trait || ev.pointerId !== trait.id) return; const p = pt(ev), q = trait[trait.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) * k < 2) return; g.beginPath(); g.moveTo(...q); g.lineTo(...p); g.stroke(); trait.push(p); };
  cv.onpointerup = cv.onpointercancel = ev => { if (!trait || ev.pointerId !== trait.id) return; if (trait.length > 1) traits.push(trait); trait = null; };
}
const suiviSig = new ResizeObserver(() => { const cv = $('#sig'); if (!cv || !vueSig) return; const r = cv.getBoundingClientRect(); if (r.width && r.height && (Math.abs(r.width - vueSig.l) > 1 || Math.abs(r.height - vueSig.h) > 1)) prepareSignature(true); });
// Tracé enregistré : cadre visible ramené à 1 000 de large
const traceSvg = () => { const { l, k, dx, dy } = vueSig, z = 1000 / l; return traits.map(t => t.map((p, i) => (i ? 'L' : 'M') + Math.round((p[0] * k + dx) * z) + ' ' + Math.round((p[1] * k + dy) * z)).join('')).join(''); };
const longueur = () => traits.reduce((s, t) => s + t.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - t[i][0], p[1] - t[i][1]), 0), 0);

// ---------- Photos : réduites à 1 600 points et débarrassées de leurs informations cachées (lieu de prise de vue…) avant tout envoi
function prendrePhoto(suite) {
  const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.setAttribute('capture', 'environment'); i.hidden = true; document.body.appendChild(i);
  i.oncancel = () => i.remove();
  i.onchange = () => { const f = i.files[0]; i.remove(); if (!f) return; reduire(f).then(suite).catch(() => message('Photo illisible.', true)); };
  i.click();
}
function reduire(f) {
  return new Promise((ok, non) => { const im = new Image(), u = URL.createObjectURL(f); im.onerror = non; im.onload = () => {
    const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k);
    cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u); cv.toBlob(b => b ? ok(b) : non(), 'image/jpeg', 0.75); }; im.src = u; });
}

// ---------- Actions
const courant = () => { const e = engage(route()[1]); return { e, c: controleDe(e) }; };
function concerter(etat) {
  const { e, c } = courant(), cle = route()[3], sol = val('sol').trim(), part = S.b.part || [S.moi.nom];
  if (!part.length) return message('Indiquez qui a pris part à la décision.', true);
  if (!etat) return message('Choisissez ce que devient le point.', true);
  if (!sol) return message(/nc|absent/.test(etat) ? 'Indiquez en quelques mots pourquoi le refus est maintenu.' : 'La solution retenue est obligatoire.', true);
  const dec = { point: cle, etat, solution: sol, participants: part, par: qui(), at: maintenant() }, d = { decisions: { __ajout: dec } };
  const apres = M.bilan(avecMaj(c, d));
  majControle(e, c, d).catch(() => {});
  message(/nc|absent/.test(etat) ? 'Refus de départ maintenu.' : 'Décision enregistrée.');
  if (!/nc|absent/.test(etat) && apres.pretASigner && !apres.bloquants.length) aller('fiche', e.id, 'signature'); else aller('fiche', e.id);
}
// Le permis n'est plus « corrigé » : les données de l'engagement s'affichent de nouveau
const sansCorrection = (e, c) => e.permisCorrige ? [{ op: 'maj', p: 'ct_epreuves/' + c.epreuve.id + '/engages/' + e.id, d: { permisCorrige: null } }] : [];
// Ferme les sessions Google du navigateur, puis propose un lien de retour vers e-Control
const SORTIE_GOOGLE = 'https://accounts.google.com/Logout?hl=fr&continue=' + encodeURIComponent('https://appengine.google.com/_ah/logout?continue=' + location.origin + '/');
const A = {
  entrer() { Base.connecter().catch(e => { if (!/popup-closed|cancelled/.test(e.code || '')) message('Connexion impossible : ' + (e.code || e.message), true); }); },
  sortir() { if (Object.values(S.attente).some(Boolean)) return message('Des saisies ou des photos attendent encore leur envoi : restez connecté jusqu’à ce que la liste affiche « Tout est enregistré ».', true); 
    // Sur un iPad partagé, Google garde la session ouverte : sans la fermer aussi, le suivant pourrait reprendre ce compte d'un simple appui.
    const d = $('#question'); d.innerHTML = `<p><b>Cet iPad est-il partagé ?</b></p><p class="petit">Si oui, fermez aussi votre session Google : sinon, le suivant pourrait rouvrir votre compte, et votre messagerie, sans mot de passe. Toutes les sessions Google ouvertes dans ce navigateur seront fermées.</p>
      <div class="actions pilees"><button class="b bleu" id="tout">iPad partagé : fermer aussi Google</button><button class="b" id="seul">Mon appareil : quitter e-Control seulement</button><button class="b" id="non">Annuler</button></div>`;
    $('#non').onclick = () => d.close(); $('#seul').onclick = () => { d.close(); Base.deconnecter(); };
    $('#tout').onclick = () => { if (!navigator.onLine) return message('Il faut du réseau pour fermer la session Google.', true); d.close(); Base.deconnecter(SORTIE_GOOGLE); };
    d.showModal(); },
  nom(b) { S.qui = b.dataset.id; S.chiffres = ''; rendre(); },
  autrenom() { S.qui = null; S.chiffres = ''; rendre(); },
  touche(b) { chiffre(b.dataset.c); },
  // Relais : la remarque en cours de frappe est enregistrée au nom de celui qui part, une fiche vide est rendue
  relais() {
    const t = document.activeElement; if (t && t.dataset && t.dataset.note) noter(t); clearTimeout(tNote); clearTimeout(tCurseur);
    if (route()[0] === 'fiche') { const { e, c } = courant(); if (e) rendreFiche(e, c); }
    verrouiller(); S.q = ''; S.filtre = 'tous'; aller(); rendre();
  },
  sortirposte() {
    if (Object.values(S.attente).some(Boolean)) return message('Des saisies ou des photos attendent encore leur envoi : gardez l’iPad connecté jusqu’au retour du réseau.', true);
    demander('Déconnecter cet iPad d’e-Control ? Inutile entre deux commissaires. Pour le reconnecter, il faudra du réseau et le compte Google de l’iPad. Ce compte reste ouvert dans les autres applications.', 'Déconnecter', () => { memoire.ecrire(MEMOIRE, null); Base.deconnecter(); });
  },
  async comok(b) {
    const id = b.dataset.id, h = D.commissaires.find(x => x.id === id), nom = val('cnom', h ? h.nom : '').trim(), code = val('ccode').trim();
    if (!nom) return message('Le nom est nécessaire.', true);
    if (code ? !M.codeValide(code) : !h || !codeDe(id)) return message('Le code doit comporter exactement 4 chiffres.', true);
    const cle = id || 'c-' + M.slug(nom); if (D.commissaires.some(x => x.id !== id && (x.id === cle || M.slug(x.nom) === M.slug(nom)))) return message('Ce nom est déjà dans la liste.', true);
    const ops = [{ op: 'creer', p: 'ct_commissaires/' + cle, d: { nom, actif: h ? h.actif : true } }]; if (code) ops.push({ op: 'creer', p: 'ct_codes/' + cle, d: await M.creerCode(code) });
    S.form = null; S.b = {}; ecrire(ops).then(() => message(code ? 'Commissaire et code enregistrés.' : 'Nom enregistré.')).catch(() => {}); rendre();
  },
  comactif(b) { const h = D.commissaires.find(x => x.id === b.dataset.id), f = () => ecrire([{ op: 'maj', p: 'ct_commissaires/' + h.id, d: { actif: !h.actif } }]).catch(() => {}); if (h.actif) demander(`Retirer l’accès de ${h.nom} ? Ses contrôles passés sont conservés.`, 'Retirer', f); else f(); },
  page(b) { aller(...(b.dataset.p ? [b.dataset.p] : [])); },
  liste() { const { e, c } = courant(); if (e) rendreFiche(e, c); aller(); },
  fiche() { aller('fiche', route()[1]); },
  filtre(b) { S.filtre = b.dataset.f; rendre(); },
  horsliste() { S.form = 'horsliste'; S.b = {}; rendre(); $('#f-n').focus(); },
  fermerform() { S.form = null; S.b = {}; rendre(); },
  formu(b) { S.form = b.dataset.f; S.b = {}; rendre(); },
  formv(b) { S.form = b.dataset.f; S.b = {}; rendre(); },
  ouvrir(b) { const e = engage(b.dataset.e); if (!controleDe(e)) creerControle(e, e.rang || 1).catch(() => {}); aller('fiche', e.id); },
  ajouter() {
    const nom = val('nom').trim(), v = lireVehicule({}), n = val('n').trim();
    if (!nom || !v.immat) return message('Le nom du pilote et l’immatriculation sont nécessaires.', true);
    const im = M.normImmat(v.immat), dbl = D.engages.find(e => (n && String(e.n) === n) || M.normImmat((controleDe(e) || e).vehicule.immat) === im);
    const ajout = () => {
      const id = 'hl-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), e = { n, prenom: val('prenom').trim(), nom, licence: val('licence'), asa: val('asa').trim(), vehicule: v, permis: {}, rang: 1, horsListe: true, essai: reglages().essai };
      ecrire([{ op: 'creer', p: 'ct_epreuves/' + epreuve().id + '/engages/' + id, d: e }]).catch(() => {});
      creerControle({ id, ...e }, 1).catch(() => {}); D.engages = D.engages.concat([{ id, ...e }]); aller('fiche', id);
    };
    if (dbl) demander(`${M.nomPilote(dbl)} (n° ${dbl.n || '—'}) est déjà dans la liste avec ce numéro ou cette immatriculation. Ajouter quand même ?`, 'Ajouter', ajout); else ajout();
  },
  reprendre() { const { e, c } = courant(); demander(`Reprendre la fiche ouverte par ${c.ouvertPar.nom} ? Elle ne sera plus modifiable sur son iPad.`, 'Reprendre', () => majControle(e, c, { ouvertPar: { ...qui(), at: maintenant() } }).catch(() => {})); },
  etat(b) { const { e, c } = courant(), id = b.dataset.p, s = b.dataset.s, o = (c.points || {})[id] || {}; if (o.s === s) return; const p = { s, par: S.moi.nom, at: maintenant() }; if (s !== 'ok') p.note = val('r-' + id, o.note).trim(); delete S.b['r-' + id]; majControle(e, c, { ['points.' + id]: p }).catch(() => {}); clearTimeout(tCurseur); if (s !== 'ok') tCurseur = setTimeout(() => { const t = $('#r-' + id); if (t && !frappe()) t.focus({ preventScroll: true }); }, 150); },
  fixer(b) { const { e, c } = courant(), id = b.dataset.p, note = val('r-' + id, ((c.points || {})[id] || {}).note).trim(); if (!note) return message('Écrivez d’abord la remarque.', true); clearTimeout(tNote); clearTimeout(tCurseur); majControle(e, c, { ['points.' + id]: { s: 'nc', note, fixe: true, par: S.moi.nom, at: maintenant() } }).catch(() => {}); if (document.activeElement) document.activeElement.blur(); delete S.b['r-' + id]; rendre(); },
  permis(b) { const { e, c } = courant(), s = b.dataset.s; if (s === 'corrige') { S.form = 'permis'; S.b = {}; rendre(); return; } S.form = null; S.b = {}; if ((c.permis || {}).s !== s) majControle(e, c, { permis: { s, par: S.moi.nom, at: maintenant() } }, sansCorrection(e, c)).catch(() => {}); rendre(); },
  permisok() {
    const { e, c } = courant(), a = e.permisCorrige || e.permis || {}, num = val('pnum', a.num).trim(); if (!num) return message('Le numéro du permis est nécessaire.', true);
    const k = { num, date: val('pdate', a.date), lieu: val('plieu', a.lieu).trim(), par: S.moi.nom, at: maintenant() }; S.form = null; S.b = {};
    // Rien ne diffère de l'engagement : le permis est concordant, pas corrigé
    const o = e.permis || {}; if (o.num && ['num', 'date', 'lieu'].every(x => (k[x] || '') === (o[x] || ''))) return A.permis({ dataset: { s: 'ok' } });
    majControle(e, c, { permis: { s: 'corrige', par: S.moi.nom, at: maintenant() } }, [{ op: 'maj', p: 'ct_epreuves/' + c.epreuve.id + '/engages/' + e.id, d: { permisCorrige: k } }]).catch(() => {}); rendre();
  },
  vehiculeok() {
    const { e, c } = courant(), autre = S.form === 'autre', v = lireVehicule(autre ? {} : c.vehicule); if (!v.immat) return message('L’immatriculation est nécessaire.', true);
    const lic = autre ? c.licence : val('licence', c.licence); S.form = null; S.b = {};
    const pil = c.fiche.rubriques.filter(r => r.pilote).flatMap(r => r.points.map(p => p.id)), pts = {}; pil.forEach(id => { if ((c.points || {})[id]) pts[id] = c.points[id]; });
    // Voiture déjà signée, refusée ou passée en concertation : son contrôle est conservé et un autre est ouvert
    if (autre && M.aGarder(c)) { creerControle(e, (e.rang || 1) + 1, v, (c.signatures || []).length ? null : { points: pts, permis: c.permis || {} }).catch(() => {}); window.scrollTo(0, 0); return; }
    const d = { vehicule: v, immatN: M.normImmat(v.immat), licence: lic }; if (autre) d.points = pts;
    majControle(e, c, d, [{ op: 'maj', p: 'ct_epreuves/' + c.epreuve.id + '/engages/' + e.id, d: { vehicule: v, licence: lic, vehiculeModifie: true } }]).catch(() => {}); rendre();
  },
  manque() { const { c } = courant(), m = M.bilan(c).manque[0]; if (m) { const el = $('#' + m.point); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('vise'); setTimeout(() => el.classList.remove('vise'), 1800); } },
  erreur(b) { S.form = 'erreur-' + b.dataset.p; S.b = {}; rendre(); },
  eet(b) { S.b.eet = b.dataset.s; rendre(); },
  erreurok(b) {
    const { e, c } = courant(), cle = b.dataset.p, et = val('eet', ''); if (!et) return message('Choisissez le véritable état.', true);
    const d = M.corrigerRefus(c, cle, et, val('enote', ((c.points || {})[cle] || {}).note), qui(), maintenant()); if (!d) return message('La remarque est obligatoire.', true);
    S.form = null; S.b = {}; majControle(e, c, d).catch(() => {}); rendre(); message('Refus corrigé.');
  },
  photo(b) { const { e, c } = courant(), point = b.dataset.p; prendrePhoto(blob => {
    const x = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), point, par: S.moi.nom, at: maintenant() }, c2 = controleDe(e);
    if (!c2 || c2.id !== c.id || !modifiable(c2)) return message('La fiche n’est plus modifiable : photo non ajoutée.', true);
    Base.photos.deposer(cheminPhoto(c, x), blob).then(() => { majControle(e, c2, { photos: { __ajout: x } }).catch(() => {}); rendre(); }).catch(() => message('Photo impossible à garder sur cet appareil (mémoire pleine ?).', true));
  }); },
  voirphoto(b) {
    const { e, c } = courant(), t = [c].concat(historique(c.immatN)).find(x => x.id === b.dataset.c), x = t && (t.photos || []).find(y => y.id === b.dataset.id); if (!x) return;
    const u = Base.photos.adresse(cheminPhoto(t, x), () => {}); if (!u) return message('Cette photo n’est pas encore arrivée de l’autre iPad.');
    const d = $('#question'), sup = t.id === c.id && modifiable(c);
    d.innerHTML = `<img class="grande" src="${esc(u)}" alt="Photo du point contrôlé"><p class="petit">${esc(x.par)} · ${M.dateFr(x.at)} à ${heure(x.at)}</p><div class="actions">${sup ? '<button class="b rougec" id="suppr">Supprimer</button>' : ''}<button class="b bleu" id="non">Fermer</button></div>`;
    $('#non').onclick = () => d.close(); if (sup) $('#suppr').onclick = () => { d.close(); majControle(e, c, { photos: c.photos.filter(y => y.id !== x.id) }).catch(() => {}); Base.photos.supprimer(cheminPhoto(c, x)); rendre(); };
    d.showModal();
  },
  concerter(b) { aller('fiche', route()[1], 'concertation', b.dataset.p); },
  cetat(b) { S.b.etat = b.dataset.s; rendre(); },
  autoriser() { concerter(val('etat', '')); },
  maintenir() { concerter(route()[3] === 'permis' ? 'absent' : 'nc'); },
  signer() { aller('fiche', route()[1], 'signature'); },
  effacer() { $('#aide').hidden = false; prepareSignature(); },
  valider() {
    const { e, c } = courant(); if (!M.bilan(c).pretASigner) return message('La fiche n’est pas complète, ou elle est déjà signée.', true);
    if (longueur() < 60) return message('Le pilote doit signer dans le cadre.', true);
    const svg = traceSvg(); if (svg.length > 60000) return message('Signature trop longue : effacez et recommencez.', true);
    const at = maintenant(), nc = M.bilan(c).bloquants.length;
    majControle(e, c, { signatures: { __ajout: { svg, lieu: val('lieu', c.epreuve.lieu).trim(), date: at.slice(0, 10), at, par: qui(), nd: (c.decisions || []).length } } }).catch(() => {});
    message(nc ? 'Passeport signé. Départ toujours refusé.' : 'Passeport signé. Départ autorisé.'); aller();
  },
  choisir(b) { ecrire([{ op: 'creer', p: 'ct_reglages/general', d: { ...reglagesNus(), epreuve: b.dataset.id } }]).catch(() => {}); },
  creerepreuve() { const nom = val('enom').trim(), date = val('edate'); if (!nom || !date) return message('Le nom et la date sont nécessaires.', true); const id = date + '-' + M.slug(nom); S.form = null; ecrire([{ op: 'creer', p: 'ct_epreuves/' + id, d: { nom, date, lieu: val('elieu').trim(), essai: false } }, { op: 'creer', p: 'ct_reglages/general', d: { ...reglagesNus(), epreuve: id } }]).catch(() => {}); S.b = {}; rendre(); },
  charger() { const j = window.JeuEssai(), { id, ...ep } = j.epreuve; ecrire([{ op: 'creer', p: 'ct_epreuves/' + id, d: ep }, { op: 'creer', p: 'ct_reglages/general', d: { ...reglagesNus(), epreuve: id, essai: true } }].concat(j.engages.map(({ id: k, ...e }) => ({ op: 'creer', p: 'ct_epreuves/' + id + '/engages/' + k, d: e })))).then(() => message('Épreuve d’essai chargée : 15 pilotes inventés.')).catch(() => {}); },
  purger() {
    const l = (D.controles || []).filter(c => c.essai), h = (D.engages || []).filter(e => e.essai), ep = epreuve(); if (!ep || !(l.length + h.length)) return message('Aucun essai à effacer.');
    const p = 'ct_epreuves/' + ep.id, ids = new Set(l.map(c => c.engage).concat(h.map(e => e.id)));
    demander(`Effacer définitivement ${l.length} contrôle(s) d’essai et ${h.length} engagé(s) d’essai de « ${ep.nom} » ? Les contrôles réels sont conservés.`, 'Effacer', () => Promise.all(l.flatMap(c => (c.photos || []).map(x => Base.photos.supprimer(cheminPhoto(c, x))))).then(() => ecrire(l.map(c => ({ op: 'sup', p: pC(c) })).concat(h.map(e => ({ op: 'sup', p: p + '/engages/' + e.id })), [...ids].map(i => ({ op: 'sup', p: p + '/resume/' + i }))))).then(() => message('Essais effacés.')).catch(() => {}));
  },
  ajouthabil() { const m = val('hmail').trim().toLowerCase(), nom = val('hnom').trim(); if (!/^\S+@\S+\.\S+$/.test(m) || !nom) return message('L’adresse et le nom sont nécessaires.', true); if (D.habilites.some(h => h.id === m)) return message('Cette adresse est déjà dans la liste.', true); S.form = null; ecrire([{ op: 'creer', p: 'ct_habilites/' + m, d: { nom, role: val('hrole', 'ipad'), actif: true } }]).catch(() => {}); S.b = {}; rendre(); },
  majhabil(b) {
    const h = D.habilites.find(x => x.id === b.dataset.id), nom = val('hnom', h.nom).trim(), role = val('hrole', h.role); if (!nom) return message('Le nom est nécessaire.', true);
    const f = () => { S.form = null; S.b = {}; ecrire([{ op: 'maj', p: 'ct_habilites/' + h.id, d: { nom, role } }]).then(() => message('Compte mis à jour.')).catch(() => {}); rendre(); };
    if (role === 'admin' && h.role !== 'admin') demander(`Donner l’accès à toute la gestion au compte ${h.id} ?`, 'Donner l’accès', f); else f();
  },
  habil(b) { const h = D.habilites.find(x => x.id === b.dataset.id); const f = () => ecrire([{ op: 'maj', p: 'ct_habilites/' + h.id, d: { actif: !h.actif } }]).catch(() => {}); if (h.actif) demander(`Retirer l’habilitation de ${h.nom} ?`, 'Retirer', f); else f(); }
};
const reglagesNus = () => { const { essai, permisLevable, epreuve: x } = reglages(); return { essai, permisLevable, epreuve: x }; };
document.addEventListener('click', ev => { const b = ev.target.closest('[data-a]'); if (b && !b.disabled && A[b.dataset.a]) A[b.dataset.a](b); });
let tNote = 0, tCurseur = 0; // tCurseur : curseur placé dans la remarque après l’appui ; annulé si le refus est enregistré avant
function noter(t) { clearTimeout(tNote); const { e, c } = courant(), id = t.dataset.note, o = c && (c.points || {})[id]; if (!o || o.s === 'ok' || !modifiable(c) || o.fixe || (o.note || '') === t.value.trim()) return; majControle(e, c, { ['points.' + id + '.note']: t.value.trim() }).catch(() => {}); }
document.addEventListener('input', ev => {
  const t = ev.target; if (t.id === 'q') { S.q = t.value; $('#lignes').innerHTML = lignes(); return; }
  if (t.dataset.b) S.b[t.dataset.b] = t.value;
  if (t.dataset.note) { clearTimeout(tNote); tNote = setTimeout(() => noter(t), 900); }
});
document.addEventListener('change', ev => {
  const t = ev.target; if (t.dataset.note) noter(t);
  if (t.dataset.part) { const p = new Set(S.b.part || [S.moi.nom]); t.checked ? p.add(t.dataset.part) : p.delete(t.dataset.part); S.b.part = [...p]; }
  if (t.dataset.reg) ecrire([{ op: 'creer', p: 'ct_reglages/general', d: { ...reglagesNus(), [t.dataset.reg]: t.checked } }]).catch(() => {});
});

rendre();
if (window.DEMO || /[?&]demo\b/.test(location.search)) window.demarrer(window.BaseDemo());
else import('./base-firebase.js?v=' + VERSION_OUTIL).catch(() => { S.acces = 'attente'; app.innerHTML = '<main class="accueil"><div class="carte"><h1>Pas de réseau</h1><p>La première ouverture demande une connexion. Réessayez dès que le réseau est revenu.</p></div></main>'; });
if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.DEMO) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
