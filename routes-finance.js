// routes-finance.js — scolarité : paiements, impayés, dépenses, rapports
const M = require('./models');
const C = require('./calculs');
const O = require('./outils');
const { ah, erreur, nomUser, idValide, texte, montant, R, exiger, anneeCourante, mapPar, nomComplet, periode, dateOuNull, echapper, envoyerCsv, fmtJour } = O;
const { Paiement, Inscription, Classe, Eleve, Depense, MODES, getSettings, journaliser, prochainNumero } = M;

module.exports = (app) => {
  const libellesAutorises = (classe) => ['Scolarité', 'Inscription', ...((classe && classe.frais) || []).map((f) => f.libelle)];

  app.post('/api/paiements', exiger(R.ecrireFinance), ah(async (req, res) => {
    const b = req.body || {};
    const insc = await Inscription.findById(idValide(String(b.inscriptionId || ''), 'Inscription')).lean();
    if (!insc) throw erreur('Inscription introuvable.', 404);
    const [classe, eleve, anciens] = await Promise.all([Classe.findById(insc.classeId).lean(), Eleve.findById(insc.eleveId).lean(), Paiement.find({ inscriptionId: insc._id, statut: 'valide' }).lean()]);
    const m = montant(b.montant, 'Montant');
    if (m < 1) throw erreur('Le montant doit être supérieur à 0.');
    const s = C.solde(classe, insc, anciens);
    if (s.du === 0) throw erreur("Aucun frais n'est défini pour cette classe : renseigne-les dans la fiche de la classe.");
    if (m > s.reste) throw erreur(`Le montant dépasse le reste à payer (${s.reste}).`);
    const mode = b.mode || 'especes';
    if (!MODES.includes(mode)) throw erreur('Mode de paiement invalide.');
    const date = dateOuNull(b.date, 'Date') || new Date();
    if (date > new Date(Date.now() + 86400000)) throw erreur('La date ne peut pas être dans le futur.');
    const p = await Paiement.create({
      numero: await prochainNumero('R'), inscriptionId: insc._id, eleveId: insc.eleveId, anneeId: insc.anneeId, eleveNom: nomComplet(eleve), classeNom: classe ? classe.nom : '',
      libelle: texte(b.libelle, 60) || 'Scolarité', montant: m, mode, date, note: texte(b.note, 200), utilisateur: nomUser(req),
    });
    await journaliser(nomUser(req), 'Paiement de scolarité', `${p.numero} ${p.eleveNom} ${m}`);
    res.status(201).json({ ...p.toObject(), reste: s.reste - m });
  }));

  app.get('/api/paiements', exiger(R.lireFinance), ah(async (req, res) => {
    const filtre = {};
    if (req.query.inscriptionId) filtre.inscriptionId = idValide(String(req.query.inscriptionId), 'Inscription');
    else { const p = periode(req.query); filtre.date = { $gte: p.debut, $lte: p.fin }; }
    if (req.query.statut === 'annule' || req.query.statut === 'valide') filtre.statut = req.query.statut;
    const q = texte(req.query.q, 60);
    if (q) { const re = new RegExp(echapper(q), 'i'); filtre.$or = [{ numero: re }, { eleveNom: re }, { classeNom: re }]; }
    res.json(await Paiement.find(filtre).sort({ date: -1, numero: -1 }).limit(2000).lean());
  }));

  app.get('/api/paiements/:id', exiger(R.lireFinance), ah(async (req, res) => {
    const p = await Paiement.findById(idValide(req.params.id)).lean();
    if (!p) throw erreur('Paiement introuvable.', 404);
    const [insc, s, an] = await Promise.all([Inscription.findById(p.inscriptionId).lean(), getSettings(), M.Annee.findById(p.anneeId).lean()]);
    const [classe, tous, eleve] = await Promise.all([insc ? Classe.findById(insc.classeId).lean() : null, Paiement.find({ inscriptionId: p.inscriptionId }).lean(), Eleve.findById(p.eleveId).lean()]);
    res.json({ paiement: p, eleve, solde: insc ? C.solde(classe, insc, tous) : null, annee: an ? an.libelle : '', ecole: { ecole: s.ecole, adresse: s.adresse, telephone: s.telephone, email: s.email, logo: s.logo, devise: s.devise, messageRecu: s.messageRecu } });
  }));

  app.post('/api/paiements/:id/annuler', exiger(R.annulerFinance), ah(async (req, res) => {
    const motif = texte((req.body || {}).motif, 200);
    if (!motif) throw erreur("Le motif de l'annulation est obligatoire.");
    const p = await Paiement.findOneAndUpdate({ _id: idValide(req.params.id), statut: 'valide' }, { $set: { statut: 'annule', annulePar: nomUser(req), motifAnnulation: motif, dateAnnulation: new Date() } }, { new: true });
    if (!p) throw erreur('Paiement introuvable ou déjà annulé.', 404);
    await journaliser(nomUser(req), 'Annulation de paiement', `${p.numero} : ${motif}`);
    res.json(p);
  }));

  // ------------------------------------------------------------ Situation de la scolarité (impayés)
  async function situation(req) {
    const an = await anneeCourante(req);
    const filtre = { anneeId: an._id };
    if (req.query.classeId) filtre.classeId = idValide(String(req.query.classeId), 'Classe');
    const [insc, classes, pay] = await Promise.all([Inscription.find(filtre).lean(), Classe.find({ anneeId: an._id }).lean(), Paiement.find({ anneeId: an._id, statut: 'valide' }).lean()]);
    const eleves = await Eleve.find({ _id: { $in: insc.map((i) => i.eleveId) } }).lean();
    const cm = mapPar(classes), em = mapPar(eleves);
    const parInsc = new Map();
    pay.forEach((p) => { const k = String(p.inscriptionId); if (!parInsc.has(k)) parInsc.set(k, []); parInsc.get(k).push(p); });
    let lignes = insc.map((i) => {
      const e = em.get(String(i.eleveId)) || {}, c = cm.get(String(i.classeId));
      const ps = parInsc.get(String(i._id)) || [];
      const s = C.solde(c, i, ps);
      const dernier = ps.reduce((d, p) => (!d || p.date > d ? p.date : d), null);
      return { inscriptionId: i._id, eleveId: i.eleveId, matricule: e.matricule, nom: e.nom, prenom: e.prenom, statut: e.statut, classeId: i.classeId, classeNom: c ? c.nom : '', tuteurNom: e.tuteurNom, tuteurTelephone: e.tuteurTelephone, ...s, dernierPaiement: dernier };
    }).sort((x, y) => (x.classeNom || '').localeCompare(y.classeNom || '') || (x.nom || '').localeCompare(y.nom || ''));
    const total = { du: 0, paye: 0, reste: 0, nbImpayes: 0 };
    lignes.forEach((l) => { total.du += l.du; total.paye += l.paye; total.reste += l.reste; if (l.reste > 0) total.nbImpayes++; });
    if (req.query.seulement === 'impayes') lignes = lignes.filter((l) => l.reste > 0);
    return { annee: an, lignes, total, taux: total.du ? Math.round((total.paye / total.du) * 100) : null };
  }
  app.get('/api/scolarite/situation', exiger(R.lireFinance), ah(async (req, res) => res.json(await situation(req))));
  app.get('/api/export/impayes', exiger(R.lireFinance), ah(async (req, res) => {
    req.query.seulement = 'impayes';
    const r = await situation(req);
    envoyerCsv(res, `impayes-${r.annee.libelle}.csv`, ['Matricule', 'Nom', 'Prénom', 'Classe', 'Dû', 'Payé', 'Reste', 'Tuteur', 'Téléphone'], r.lignes.map((l) => [l.matricule, l.nom, l.prenom, l.classeNom, l.du, l.paye, l.reste, l.tuteurNom, l.tuteurTelephone]));
  }));
  app.get('/api/export/paiements', exiger(R.lireFinance), ah(async (req, res) => {
    const p = periode(req.query);
    const l = await Paiement.find({ date: { $gte: p.debut, $lte: p.fin } }).sort({ date: 1 }).lean();
    envoyerCsv(res, `paiements-${p.du}_${p.au}.csv`, ['Reçu', 'Date', 'Élève', 'Classe', 'Libellé', 'Montant', 'Mode', 'Statut', 'Saisi par'], l.map((x) => [x.numero, x.date, x.eleveNom, x.classeNom, x.libelle, x.montant, x.mode, x.statut, x.utilisateur]));
  }));

  // ------------------------------------------------------------ Dépenses
  app.get('/api/depenses', exiger(R.lireFinance), ah(async (req, res) => {
    const p = periode(req.query);
    res.json(await Depense.find({ date: { $gte: p.debut, $lte: p.fin } }).sort({ date: -1 }).lean());
  }));
  app.post('/api/depenses', exiger(R.ecrireFinance), ah(async (req, res) => {
    const b = req.body || {};
    const libelle = texte(b.libelle, 150);
    if (!libelle) throw erreur('Le libellé est obligatoire.');
    const m = montant(b.montant, 'Montant');
    if (m < 1) throw erreur('Le montant doit être supérieur à 0.');
    const d = await Depense.create({ date: dateOuNull(b.date, 'Date') || new Date(), categorie: texte(b.categorie, 60) || 'Autre', libelle, montant: m, utilisateur: nomUser(req) });
    res.status(201).json(d);
  }));
  app.delete('/api/depenses/:id', exiger(R.ecrireFinance), ah(async (req, res) => { await Depense.deleteOne({ _id: idValide(req.params.id) }); res.json({ ok: true }); }));

  // ------------------------------------------------------------ Rapport financier
  app.get('/api/rapports/finance', exiger(R.lireFinance), ah(async (req, res) => {
    const p = periode(req.query);
    const [pay, dep, sit] = await Promise.all([Paiement.find({ date: { $gte: p.debut, $lte: p.fin }, statut: 'valide' }).lean(), Depense.find({ date: { $gte: p.debut, $lte: p.fin } }).lean(), situation({ query: {}, user: req.user })]);
    const somme = (l, f) => l.reduce((s, x) => s + f(x), 0);
    const grouper = (l, cle) => { const o = {}; l.forEach((x) => { o[cle(x)] = (o[cle(x)] || 0) + x.montant; }); return o; };
    const recettes = somme(pay, (x) => x.montant), depenses = somme(dep, (x) => x.montant);
    const parClasse = {};
    sit.lignes.forEach((l) => { const o = (parClasse[l.classeNom] ||= { classe: l.classeNom, du: 0, paye: 0, reste: 0 }); o.du += l.du; o.paye += l.paye; o.reste += l.reste; });
    res.json({
      du: p.du, au: p.au, recettes, nbPaiements: pay.length, parMode: grouper(pay, (x) => x.mode), parLibelle: grouper(pay, (x) => x.libelle),
      depenses, parCategorie: grouper(dep, (x) => x.categorie), solde: recettes - depenses,
      annee: { libelle: sit.annee.libelle, ...sit.total, taux: sit.taux, nbEleves: sit.lignes.length }, parClasse: Object.values(parClasse),
    });
  }));
};
module.exports.fmtJour = fmtJour;
