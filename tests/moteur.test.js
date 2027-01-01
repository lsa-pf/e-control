// Essais du moteur : node --test tests/moteur.test.js
const test = require('node:test'), assert = require('node:assert');
const M = require('../moteur.js');
const ep = { id: 'e', nom: 'Slalom', date: '2027-03-20' }, qui = { uid: 'u', nom: 'Hiro A.' };
const eng = l => ({ id: 'x', n: '3', prenom: 'Teiva', nom: 'Marama', licence: l, vehicule: { marque: 'Peugeot', modele: '106', immat: '158 432-p' } });
const plein = (l) => { const c = M.nouveauControle(ep, eng(l), qui, '2027-03-20T07:00', true); M.tousPoints(c.fiche).forEach(p => { if (M.exige(p, l)) c.points[p.id] = { s: 'ok' }; }); c.permis = { s: 'ok' }; return c; };

test('24 points, identifiants uniques', () => { const p = M.tousPoints(M.FICHE_2026); assert.equal(p.length, 24); assert.equal(new Set(p.map(x => x.id)).size, 24); });
test('immatriculation comparée sans espaces ni tirets', () => assert.equal(M.normImmat('158 432-p'), '158432P'));
test('combinaison non exigée à la journée seulement', () => { assert.equal(M.bilan(plein('jour')).na, 1); assert.equal(M.bilan(plein('annee')).na, 0); assert.equal(M.bilan(plein('annee')).ok, 24); });
test('contrôle neuf : rien à signer', () => { const b = M.bilan(M.nouveauControle(ep, eng('annee'), qui, 't', true)); assert.equal(b.manque.length, 25); assert.equal(b.pretASigner, false); });
test('remarque obligatoire pour « À vérifier » et « Non conforme »', () => { for (const s of ['av', 'nc']) { const c = plein('annee'); c.points.p06 = { s }; assert.equal(M.bilan(c).pretASigner, false); c.points.p06.note = 'fixation'; c.points.p06.fixe = true; assert.equal(M.bilan(c).pretASigner, true); } });
test('refus de départ à enregistrer avant la signature', () => { const c = plein('annee'); c.points.p07 = { s: 'nc', note: 'x' }; assert.deepEqual(M.bilan(c).manque, [{ point: 'p07', quoi: 'refus' }]); c.points.p07.fixe = true; assert.equal(M.bilan(c).pretASigner, true); });
test('non conforme : départ refusé, même sans remarque et même signé', () => { const c = plein('annee'); c.points.p07 = { s: 'nc' }; assert.equal(M.etatControle(c).e, 'nc'); c.points.p07.note = 'x'; c.signatures = [{ nd: 0 }]; assert.equal(M.etatControle(c).e, 'nc'); });
test('permis non présenté : bloquant comme un autre point', () => { const c = plein('annee'); c.permis = { s: 'absent' }; assert.equal(M.etatControle(c).e, 'nc'); });
test('concertation : lève le blocage, garde l’origine, demande une nouvelle signature', () => {
  const c = plein('annee'); c.points.p07 = { s: 'nc', note: 'sangle effilochée' }; c.signatures = [{ nd: 0 }];
  c.decisions.push({ point: 'p07', etat: 'av', solution: 'harnais remplacé' });
  assert.equal(c.points.p07.note, 'sangle effilochée');
  assert.equal(M.etatControle(c).e, 'cours'); assert.equal(M.libelleEtat(c), 'À faire signer'); assert.equal(M.bilan(c).pretASigner, true);
  c.signatures.push({ nd: 1 }); assert.equal(M.etatControle(c).e, 'av'); assert.equal(M.libelleEtat(c), 'Contrôlé · 1 à vérifier');
});
test('refus maintenu en concertation : reste bloquant', () => { const c = plein('annee'); c.points.p07 = { s: 'nc', note: 'x' }; c.decisions.push({ point: 'p07', etat: 'nc', solution: 'pas d’accord' }); assert.equal(M.etatControle(c).e, 'nc'); });
test('résumé pour le PC course : ni permis ni immatriculation', () => { const t = JSON.stringify(M.resume({ ...eng('annee'), permis: { num: 'SECRET1' } }, plein('annee'), 't')); assert.ok(!/SECRET1|158|permis|immat/i.test(t)); });
test('contrôles précédents : même véhicule, signés, plus récents d’abord', () => {
  const c = { ...plein('annee'), id: 'c' }, v = (id, at, sig, im) => ({ id, creeAt: at, signatures: sig ? [{}] : [], immatN: im || '158432P' });
  assert.deepEqual(M.precedents([v('a', '2026-09'), v('b', '2026-09', 1), v('d', '2026-11', 1), v('z', '2026-10', 1, 'AUTRE'), v('f', '2028', 1), c], c).map(x => x.id), ['d', 'b']);
});
test('permis présenté après la concertation : la présentation l’emporte', () => { const c = plein('annee'); c.permis = { s: 'absent', at: 't1' }; c.decisions.push({ point: 'permis', etat: 'av', solution: 'x', at: 't2' }); assert.equal(M.etatPermis(c), 'av'); c.permis = { s: 'ok', at: 't3' }; assert.equal(M.etatPermis(c), 'ok'); });
test('voiture refusée puis remplacée : le refus reste dans l’historique', () => { const x = plein('annee'); x.id = 'x'; x.creeAt = '2026'; x.points.p07 = { s: 'nc', note: 'x' }; assert.equal(M.precedents([x], { ...plein('annee'), id: 'c' }).length, 1); });
test('même numéro de version partout', () => {
  const fs = require('node:fs'), l = f => fs.readFileSync(__dirname + '/../' + f, 'utf8'), v = l('app.js').match(/VERSION_OUTIL = (\d+)/)[1];
  const vus = [...(l('sw.js') + l('index.html')).matchAll(/(?:e-control-v|\?v=)(\d+)/g)].map(x => x[1]);
  assert.equal(vus.length, 10); assert.ok(vus.every(x => x === v));
});
test('refus saisi par erreur, avant signature : le point reprend son état, une trace reste, sans concertation', () => {
  const c = plein('annee'); c.points.p07 = { s: 'nc', note: 'sangle', fixe: true, par: 'Hiro A.', at: 't1' };
  assert.equal(M.corrigerRefus(c, 'p07', 'av', ' ', qui, 't2'), null);
  const d = M.corrigerRefus(c, 'p07', 'ok', '', qui, 't2');
  assert.deepEqual(d['points.p07'], { s: 'ok', par: 'Hiro A.', at: 't2' }); assert.equal(d.erreurs.__ajout.note, 'sangle'); assert.equal(d.decisions, undefined);
});
test('refus saisi par erreur, après signature : ajout signé de son auteur, nouvelle signature demandée', () => {
  const c = plein('annee'); c.points.p07 = { s: 'nc', note: 'sangle', fixe: true }; c.signatures = [{ nd: 0 }];
  const d = M.corrigerRefus(c, 'p07', 'ok', '', qui, 't2'); assert.deepEqual(Object.keys(d), ['decisions']); assert.equal(d.decisions.__ajout.par.uid, 'u');
  c.decisions.push(d.decisions.__ajout); assert.equal(M.bilan(c).bloquants.length, 0); assert.equal(M.bilan(c).pretASigner, true); assert.equal(M.aGarder({ ...c, signatures: [], points: {} }), false);
});
test('après une concertation, un refus ne se corrige plus comme une erreur', () => { const c = plein('annee'); c.points.p07 = { s: 'nc', note: 'x' }; c.decisions = [{ point: 'p07', etat: 'nc', solution: 'y' }]; assert.equal(M.corrigerRefus(c, 'p07', 'ok', '', qui, 't'), null); });
test('code : jamais en clair, propre à chaque commissaire, 4 chiffres exactement', async () => {
  const a = await M.creerCode('1234'), b = await M.creerCode('1234'); assert.notEqual(a.hash, b.hash); assert.ok(!JSON.stringify([a.sel, a.tours]).includes('1234') && a.hash.length === 64);
  assert.equal(await M.verifierCode('1234', a), true); assert.equal(await M.verifierCode('1235', a), false); assert.equal(await M.verifierCode('1234', null), false);
  assert.deepEqual(['0000', '123', '12345', '12a4', ''].map(M.codeValide), [true, false, false, false, false]);
});
test('deux iPads sur le même compte : le commissaire distingue les auteurs', () => {
  const h = { uid: 'ipad', nom: 'Hiro', com: 'c-hiro' }, m = { uid: 'ipad', nom: 'Mareva', com: 'c-mareva' };
  assert.equal(M.memeAuteur(h, { ...h, at: 't' }), true); assert.equal(M.memeAuteur(h, m), false); assert.equal(M.memeAuteur(h, { uid: 'ipad' }), false); assert.equal(M.memeAuteur({ uid: 'u' }, { uid: 'u' }), true);
  assert.equal(M.nouveauControle(ep, eng('annee'), h, 't', true).ouvertPar.com, 'c-hiro');
});
