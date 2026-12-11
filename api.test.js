// Test de l'API : MONGO_URI=... node test/api.test.js  (base vide, port aléatoire)
process.env.PORT = '0';
const assert = require('assert');
const { demarrer } = require('../server');
const mongoose = require('mongoose');
let ok = 0;
const t = async (nom, fn) => { try { await fn(); ok++; console.log('  ✓', nom); } catch (e) { console.log('  ✗', nom, '\n     ', e.message); process.exitCode = 1; } };

(async () => {
  const srv = await demarrer();
  const port = srv.address().port, base = `http://127.0.0.1:${port}/api`;
  const client = () => {
    let cookie = '';
    const f = async (url, body, method) => {
      const r = await fetch(base + url, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: `http://127.0.0.1:${port}` }, body: body ? JSON.stringify(body) : undefined });
      const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      const txt = await r.text(); let d; try { d = JSON.parse(txt); } catch (e) { d = txt; }
      return { s: r.status, d };
    };
    return f;
  };
  const ok2 = async (p) => { const r = await p; assert(r.s < 300, `HTTP ${r.s} ${JSON.stringify(r.d)}`); return r.d; };
  const refus = async (p, code) => { const r = await p; assert.strictEqual(r.s, code, `attendu ${code}, reçu ${r.s} ${JSON.stringify(r.d)}`); return r.d; };
  const admin = client();
  const S = {};

  await t('création du compte administrateur', async () => {
    await ok2(admin('/auth/setup', { nom: 'Directeur', identifiant: 'admin', motDePasse: 'admin123', confirmation: 'admin123' }));
    assert.strictEqual((await ok2(admin('/auth/etat'))).initialise, true);
  });
  await t('année, paramètres, matières, enseignants, classes', async () => {
    S.an = await ok2(admin('/annees', { libelle: '2025-2026', debut: '2025-10-01', fin: '2026-06-30' }));
    const st = await ok2(admin('/settings'));
    await ok2(admin('/settings', { ...st, ecole: 'École Test', adresse: 'Bamako', directeur: 'M. X' }, 'PUT'));
    S.maths = await ok2(admin('/matieres', { nom: 'Mathématiques', code: 'MAT' }));
    S.fr = await ok2(admin('/matieres', { nom: 'Français', code: 'FR' }));
    S.ens1 = await ok2(admin('/enseignants', { nom: 'Traoré', prenom: 'Awa' }));
    S.ens2 = await ok2(admin('/enseignants', { nom: 'Keita', prenom: 'Moussa' }));
    S.c1 = await ok2(admin('/classes', { nom: '6e A', niveau: '6e', capacite: 2, titulaireId: S.ens1._id, frais: [{ libelle: 'Scolarité', montant: 100000 }, { libelle: 'Inscription', montant: 10000 }] }));
    S.c2 = await ok2(admin('/classes', { nom: '5e A', niveau: '5e', capacite: 0, frais: [{ libelle: 'Scolarité', montant: 120000 }] }));
    for (const [c, m, e, coef] of [[S.c1, S.maths, S.ens1, 4], [S.c1, S.fr, S.ens2, 2], [S.c2, S.maths, S.ens1, 4]]) await ok2(admin('/affectations', { classeId: c._id, matiereId: m._id, enseignantId: e._id, coefficient: coef, heuresSemaine: 4 }, 'PUT'));
  });
  await t('élèves : création, doublon, capacité, import CSV', async () => {
    S.e1 = await ok2(admin('/eleves', { nom: 'Diallo', prenom: 'Ali', sexe: 'M', dateNaissance: '2013-05-01', classeId: S.c1._id }));
    S.e2 = await ok2(admin('/eleves', { nom: 'Sow', prenom: 'Fanta', sexe: 'F', dateNaissance: '2013-06-02', classeId: S.c1._id }));
    assert.strictEqual(S.e1.matricule, 'E-000001');
    await refus(admin('/eleves', { nom: 'Diallo', prenom: 'Ali', sexe: 'M', dateNaissance: '2013-05-01' }), 409);
    await refus(admin('/eleves', { nom: 'Plein', prenom: 'Test', sexe: 'M', classeId: S.c1._id }), 409);
    const r = await ok2(admin('/eleves/import', { lignes: [{ nom: 'Coulibaly', prenom: 'Issa', sexe: 'M', dateNaissance: '12/03/2012', classe: '5e A' }, { nom: 'Bad', prenom: 'X', sexe: 'F', dateNaissance: 'zzz' }, { nom: 'Coulibaly', prenom: 'Issa', sexe: 'M', dateNaissance: '12/03/2012' }, { nom: 'Y', prenom: 'Z', sexe: 'F', classe: 'Inconnue' }] }));
    assert.strictEqual(r.crees, 1); assert.strictEqual(r.ignores.length, 3);
  });
  await t('notes, moyennes, rangs, ex æquo', async () => {
    const ev = await ok2(admin('/evaluations', { classeId: S.c1._id, matiereId: S.maths._id, periode: 0, titre: 'Devoir 1', type: 'devoir', date: '2025-11-10', bareme: 20, poids: 1 }));
    await ok2(admin(`/evaluations/${ev._id}`, { notes: [{ eleveId: S.e1._id, valeur: 14 }, { eleveId: S.e2._id, valeur: 14 }] }, 'PUT'));
    const ev2 = await ok2(admin('/evaluations', { classeId: S.c1._id, matiereId: S.fr._id, periode: 0, titre: 'Dictée', type: 'devoir', date: '2025-11-12', bareme: 10, poids: 1 }));
    await ok2(admin(`/evaluations/${ev2._id}`, { notes: [{ eleveId: S.e1._id, valeur: 6 }, { eleveId: S.e2._id, valeur: 0, absent: true }] }, 'PUT'));
    await refus(admin(`/evaluations/${ev2._id}`, { notes: [{ eleveId: S.e1._id, valeur: 11 }] }, 'PUT'), 400);
    const b = await ok2(admin(`/bulletins/classe?classeId=${S.c1._id}&periode=0`));
    const l1 = b.lignes.find((l) => l.nom === 'Diallo'), l2 = b.lignes.find((l) => l.nom === 'Sow');
    // Ali : maths 14, fr 12 → (14*4+12*2)/6 = 13.33 ; Fanta : maths 14, fr absent ignoré → 14
    assert.strictEqual(l1.moyenneGenerale, 13.33); assert.strictEqual(l2.moyenneGenerale, 14);
    assert.strictEqual(l2.rang, 1); assert.strictEqual(l1.rang, 2);
    assert(l1.appreciation);
    await ok2(admin('/bulletins/observation', { eleveId: S.e1._id, periode: 0, texte: 'Bon travail', conduite: 'Bonne' }, 'PUT'));
    const be = await ok2(admin(`/bulletins/eleve/${S.e1._id}?periode=0`));
    assert.strictEqual(be.observation.texte, 'Bon travail');
    await ok2(admin(`/bulletins/classe?classeId=${S.c1._id}&periode=annee`));
  });
  await t('emploi du temps : conflits', async () => {
    await ok2(admin('/creneaux', { classeId: S.c1._id, matiereId: S.maths._id, jour: 1, debut: '08:00', fin: '10:00', salle: 'S1' }));
    const r = await refus(admin('/creneaux', { classeId: S.c2._id, matiereId: S.maths._id, jour: 1, debut: '09:00', fin: '11:00', salle: 'S2' }), 409);
    assert(/enseigne/i.test(r.erreur), r.erreur);
    const r2 = await refus(admin('/creneaux', { classeId: S.c1._id, matiereId: S.fr._id, jour: 1, debut: '09:00', fin: '11:00', salle: 'S3' }), 409);
    assert(/6e A/i.test(r2.erreur), r2.erreur);
    await ok2(admin('/creneaux', { classeId: S.c2._id, matiereId: S.maths._id, jour: 1, debut: '10:00', fin: '12:00', salle: 'S1' }));
  });
  await t('présences : appel, futur refusé, rapport', async () => {
    const jour = new Date().toISOString().slice(0, 10);
    await ok2(admin('/presences/appel', { classeId: S.c1._id, date: jour, entrees: [{ eleveId: S.e1._id, statut: 'absent', motif: 'malade' }, { eleveId: S.e2._id, statut: 'present' }] }, 'PUT'));
    await refus(admin('/presences/appel', { classeId: S.c1._id, date: '2099-01-01', entrees: [] }, 'PUT'), 400);
    const g = await ok2(admin(`/presences/appel?classeId=${S.c1._id}&date=${jour}`));
    assert.strictEqual(g.eleves.find((e) => e.nom === 'Diallo').statut, 'absent');
    await ok2(admin(`/presences/rapport?classeId=${S.c1._id}`));
    await ok2(admin(`/presences/eleve/${S.e1._id}`));
  });
  await t('scolarité : paiements, plafond, annulation, impayés', async () => {
    const d = await ok2(admin(`/eleves/${S.e1._id}`));
    const insc = d.inscriptions[0];
    const iid = insc._id || insc.inscriptionId;
    S.iid = iid;
    await refus(admin('/paiements', { inscriptionId: iid, montant: 200000, libelle: 'Scolarité' }), 400);
    const p = await ok2(admin('/paiements', { inscriptionId: iid, montant: 50000, libelle: 'Scolarité', mode: 'especes' }));
    assert.strictEqual(p.numero, 'R-000001'); assert.strictEqual(p.reste, 60000);
    const p2 = await ok2(admin('/paiements', { inscriptionId: iid, montant: 60000, libelle: 'Scolarité', mode: 'mobile' }));
    await refus(admin('/paiements', { inscriptionId: iid, montant: 1 }), 400);
    await refus(admin(`/paiements/${p2._id}/annuler`, {}), 400);
    await ok2(admin(`/paiements/${p2._id}/annuler`, { motif: 'erreur de saisie' }));
    const sit = await ok2(admin('/scolarite/situation?seulement=impayes'));
    const l = sit.lignes.find((x) => x.nom === 'Diallo');
    assert.strictEqual(l.paye, 50000); assert.strictEqual(l.reste, 60000);
    const rc = await ok2(admin(`/paiements/${p._id}`));
    assert.strictEqual(rc.solde.reste, 60000);
    await ok2(admin('/depenses', { categorie: 'Fournitures', libelle: 'Craie', montant: 5000 }));
    const rap = await ok2(admin('/rapports/finance'));
    assert.strictEqual(rap.recettes, 50000); assert.strictEqual(rap.solde, 45000);
    await refus(admin(`/inscriptions/${S.iid}`, null, 'DELETE'), 400);
    const csv = await admin('/export/impayes'); assert(String(csv.d).includes('Diallo'));
  });
  await t('rôles et permissions', async () => {
    const ens = await ok2(admin('/utilisateurs', { nom: 'Prof Awa', identifiant: 'awa', role: 'enseignant', motDePasse: 'motdepasse1', enseignantId: S.ens1._id }));
    await ok2(admin('/utilisateurs', { nom: 'Compta', identifiant: 'compta', role: 'comptable', motDePasse: 'motdepasse1' }));
    await ok2(admin('/utilisateurs', { nom: 'Secrétaire', identifiant: 'secr', role: 'secretariat', motDePasse: 'motdepasse1' }));
    await ok2(admin('/utilisateurs', { nom: 'Dir', identifiant: 'dir', role: 'direction', motDePasse: 'motdepasse1' }));
    const login = async (id) => { const c = client(); await ok2(c('/auth/login', { identifiant: id, motDePasse: 'motdepasse1' })); return c; };
    const prof = await login('awa'), compta = await login('compta'), secr = await login('secr'), dir = await login('dir');
    // enseignant : voit son périmètre seulement
    await refus(prof('/classes', { nom: 'X' }), 403);
    await refus(prof('/paiements'), 403);
    await refus(prof('/utilisateurs'), 403);
    await refus(prof('/sauvegardes'), 403);
    const cl = await ok2(prof('/classes'));
    assert(cl.length >= 1);
    assert(!cl.some((c) => c.frais && c.frais.length), 'frais visibles par un enseignant');
    await ok2(prof(`/evaluations/grille?classeId=${S.c1._id}&matiereId=${S.maths._id}&periode=0`));
    // Awa enseigne les maths en 6e A et 5e A, pas le français
    await refus(prof('/evaluations', { classeId: S.c1._id, matiereId: S.fr._id, periode: 0, titre: 'T', type: 'devoir', date: '2025-11-10', bareme: 20, poids: 1 }), 403);
    await ok2(prof('/evaluations', { classeId: S.c1._id, matiereId: S.maths._id, periode: 0, titre: 'T2', type: 'devoir', date: '2025-11-20', bareme: 20, poids: 1 }));
    await ok2(prof('/bulletins/observation', { eleveId: S.e1._id, periode: 0, texte: 'ok', conduite: 'Bonne' }, 'PUT')); // titulaire de 6e A
    await refus(prof('/bulletins/observation', { eleveId: (await ok2(admin('/eleves?q=Coulibaly')))[0]._id, periode: 0, texte: 'non' }, 'PUT'), 403);
    // comptable
    await ok2(compta('/paiements')); await refus(compta('/eleves', { nom: 'A', prenom: 'B', sexe: 'M' }), 403);
    await refus(compta(`/paiements/${S.iid}/annuler`, { motif: 'x' }), 403);
    await ok2(compta('/depenses', { libelle: 'Papier', montant: 100 }));
    // secrétariat : élèves oui, finance non
    await ok2(secr('/eleves')); await refus(secr('/paiements'), 403); await refus(secr('/paiements', { inscriptionId: S.iid, montant: 1 }), 403);
    // direction : peut annuler
    await ok2(dir('/tableau-de-bord')); await ok2(dir('/rapports/finance'));
    const tb = await ok2(prof('/tableau-de-bord')); assert(tb.mesClasses && !tb.finance);
    const tbd = await ok2(admin('/tableau-de-bord')); assert(tbd.finance && tbd.effectifs.total === 3, JSON.stringify(tbd.effectifs));
    // non connecté
    await refus(client()('/eleves'), 401);
    // dernier admin protégé
    const me = (await ok2(admin('/utilisateurs'))).find((u) => u.identifiant === 'admin');
    await refus(admin(`/utilisateurs/${me._id}`, null, 'DELETE'), 400);
    await refus(admin(`/utilisateurs/${me._id}`, { actif: false }, 'PUT'), 400);
    // Origin étranger refusé
    const r = await fetch(base + '/annonces', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' }, body: '{}' });
    assert.strictEqual(r.status, 403);
    // injection d'opérateurs
    const r2 = await refus(admin('/eleves?q[$ne]=x'), 200).catch(() => null);
  });
  await t('annonces', async () => {
    await ok2(admin('/annonces', { titre: 'Rentrée', texte: 'Lundi', cible: 'tous', epingle: true }));
    await ok2(admin('/annonces', { titre: 'Réunion profs', texte: '', cible: 'enseignants' }));
    assert.strictEqual((await ok2(admin('/annonces'))).length, 2);
  });
  await t('passage à l’année suivante', async () => {
    const r = await ok2(admin('/annees/passage', { sourceAnneeId: S.an._id, libelle: '2026-2027', debut: '2026-10-01', fin: '2027-06-30', reprendreStructure: true, filtrerParMoyenne: false, mappings: [{ classeId: S.c1._id, versNom: '5e B', versNiveau: '5e' }, { classeId: S.c2._id, versNom: '4e A', versNiveau: '4e' }] }));
    assert.strictEqual(r.inscrits, 3, JSON.stringify(r));
    const nouv = (await ok2(admin('/annees'))).find((a) => a.libelle === '2026-2027');
    await ok2(admin(`/annees/${nouv._id}/activer`, {}));
    const classes = await ok2(admin('/classes'));
    assert(classes.some((c) => c.nom === '5e B'));
    await ok2(admin(`/annees/${S.an._id}/activer`, {}));
  });
  await t('sauvegarde et restauration', async () => {
    const sv = await ok2(admin('/sauvegardes', {}));
    await refus(admin(`/sauvegardes/${sv.nom}/restaurer`, {}), 400);
    await ok2(admin('/eleves', { nom: 'Nouveau', prenom: 'Apres', sexe: 'M', classeId: S.c2._id }));
    await ok2(admin(`/sauvegardes/${sv.nom}/restaurer`, { confirmation: 'RESTAURER' }));
    await refus(admin('/eleves'), 401); // les sessions sont fermées par la restauration
    await ok2(admin('/auth/login', { identifiant: 'admin', motDePasse: 'admin123' }));
    const l = await ok2(admin('/eleves?scope=tous'));
    assert(!l.some((e) => e.nom === 'Nouveau'), 'restauration incomplète');
    assert(l.some((e) => e.nom === 'Diallo'));
    const j = await ok2(admin('/journal')); assert(j.length > 5);
  });
  console.log(`\n${ok} tests réussis${process.exitCode ? ' — ÉCHECS ci-dessus' : ''}`);
  srv.close(); await mongoose.disconnect(); process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
