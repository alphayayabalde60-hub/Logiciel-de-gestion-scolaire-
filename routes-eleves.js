// routes-eleves.js — élèves, inscriptions, présences, annonces
const M = require('./models');
const C = require('./calculs');
const O = require('./outils');
const { ah, erreur, nomUser, idValide, idOuNull, texte, montant, nombre, R, exiger, a, anneeCourante, classesAutorisees, verifierClasse, mapPar, nomComplet, fmtJour, estJour, dateOuNull, echapper, envoyerCsv } = O;
const { Eleve, Inscription, Classe, Presence, Annonce, Paiement, Annee, prochainNumero, journaliser, STATUTS_PRESENCE } = M;

module.exports = (app) => {
  // ------------------------------------------------------------ Élèves
  function lireEleve(b) {
    const nom = texte(b.nom, 80), prenom = texte(b.prenom, 80);
    if (!nom || !prenom) throw erreur('Le nom et le prénom sont obligatoires.');
    if (!['M', 'F'].includes(b.sexe)) throw erreur('Indique le sexe (M ou F).');
    const dn = dateOuNull(b.dateNaissance, 'Date de naissance');
    if (dn && (dn > new Date() || dn.getFullYear() < 1950)) throw erreur('Date de naissance invalide.');
    return {
      nom, prenom, sexe: b.sexe, dateNaissance: dn, lieuNaissance: texte(b.lieuNaissance, 80), adresse: texte(b.adresse, 200),
      tuteurNom: texte(b.tuteurNom, 100), tuteurTelephone: texte(b.tuteurTelephone, 40), tuteurLien: texte(b.tuteurLien, 40),
      statut: b.statut === 'sorti' ? 'sorti' : 'actif', remarques: texte(b.remarques, 500),
    };
  }
  async function verifierPlace(classe, exceptInscriptionId) {
    if (!classe.capacite) return;
    const n = await Inscription.countDocuments({ classeId: classe._id, ...(exceptInscriptionId ? { _id: { $ne: exceptInscriptionId } } : {}) });
    if (n >= classe.capacite) throw erreur(`La classe ${classe.nom} est pleine (${classe.capacite} places).`, 409);
  }
  async function inscrire(eleveId, classeId, extra = {}) {
    const classe = await Classe.findById(idValide(String(classeId || ''), 'Classe')).lean();
    if (!classe) throw erreur('Classe introuvable.', 404);
    if (await Inscription.exists({ eleveId, anneeId: classe.anneeId })) throw erreur('Cet élève est déjà inscrit cette année (modifie son inscription pour changer de classe).', 409);
    await verifierPlace(classe);
    return Inscription.create({ eleveId, anneeId: classe.anneeId, classeId: classe._id, remise: montant(extra.remise, 'Remise', 0), redoublant: !!extra.redoublant });
  }

  app.get('/api/eleves', ah(async (req, res) => {
    const an = await anneeCourante(req);
    const autorise = await classesAutorisees(req, an._id);
    const filtreInsc = { anneeId: an._id };
    if (req.query.classeId) filtreInsc.classeId = idValide(String(req.query.classeId), 'Classe');
    const [insc, classes] = await Promise.all([Inscription.find(filtreInsc).lean(), Classe.find({ anneeId: an._id }).lean()]);
    const cm = mapPar(classes);
    const parEleve = new Map(insc.filter((i) => !autorise || autorise.has(String(i.classeId))).map((i) => [String(i.eleveId), i]));
    const filtre = {};
    const scope = req.query.scope || 'inscrits';
    if (scope === 'inscrits' || autorise || req.query.classeId) filtre._id = { $in: [...parEleve.keys()] };
    if (req.query.statut) filtre.statut = req.query.statut === 'sorti' ? 'sorti' : 'actif';
    const q = texte(req.query.q, 60);
    if (q) { const re = new RegExp(echapper(q), 'i'); filtre.$or = [{ nom: re }, { prenom: re }, { matricule: re }, { tuteurNom: re }]; }
    let l = await Eleve.find(filtre).sort({ nom: 1, prenom: 1 }).limit(3000).lean();
    if (scope === 'sans-inscription') l = l.filter((e) => !parEleve.has(String(e._id)));
    const finance = a(req, R.lireFinance);
    let payes = new Map();
    if (finance) {
      const p = await Paiement.find({ anneeId: an._id, statut: 'valide' }).select('inscriptionId montant statut').lean();
      p.forEach((x) => payes.set(String(x.inscriptionId), (payes.get(String(x.inscriptionId)) || 0) + x.montant));
    }
    res.json(l.map((e) => {
      const i = parEleve.get(String(e._id));
      const out = { ...e, classeId: i ? i.classeId : null, classeNom: i && cm.get(String(i.classeId)) ? cm.get(String(i.classeId)).nom : '', inscriptionId: i ? i._id : null, redoublant: i ? i.redoublant : false };
      if (finance && i) { const s = C.solde(cm.get(String(i.classeId)), i, [{ statut: 'valide', montant: payes.get(String(i._id)) || 0 }]); out.du = s.du; out.paye = s.paye; out.reste = s.reste; }
      if (!a(req, R.eleves) && !finance) { delete out.adresse; delete out.remarques; }
      return out;
    }));
  }));

  app.post('/api/eleves', exiger(R.eleves), ah(async (req, res) => {
    const b = req.body || {};
    const d = lireEleve(b);
    if (await Eleve.exists({ nom: d.nom, prenom: d.prenom, dateNaissance: d.dateNaissance })) throw erreur('Un élève avec le même nom, prénom et date de naissance existe déjà.', 409);
    if (b.classeId) { const c = await Classe.findById(idValide(String(b.classeId), 'Classe')).lean(); if (!c) throw erreur('Classe introuvable.', 404); await verifierPlace(c); }
    const e = await Eleve.create({ ...d, matricule: await prochainNumero('E') });
    let insc = null;
    if (b.classeId) insc = await inscrire(e._id, b.classeId, b);
    await journaliser(nomUser(req), "Nouvel élève", `${e.matricule} ${nomComplet(e)}`);
    res.status(201).json({ ...e.toObject(), inscriptionId: insc ? insc._id : null });
  }));

  app.put('/api/eleves/:id', exiger(R.eleves), ah(async (req, res) => {
    const e = await Eleve.findByIdAndUpdate(idValide(req.params.id), { $set: lireEleve(req.body || {}) }, { new: true });
    if (!e) throw erreur('Élève introuvable.', 404);
    res.json(e);
  }));

  app.delete('/api/eleves/:id', exiger(R.structure), ah(async (req, res) => {
    const id = idValide(req.params.id);
    if (await Inscription.exists({ eleveId: id })) throw erreur("Cet élève a un historique d'inscription : passe-le en « sorti » plutôt que de le supprimer.");
    await Eleve.deleteOne({ _id: id });
    res.json({ ok: true });
  }));

  // Dossier complet d'un élève
  app.get('/api/eleves/:id', ah(async (req, res) => {
    const id = idValide(req.params.id);
    const e = await Eleve.findById(id).lean();
    if (!e) throw erreur('Élève introuvable.', 404);
    const [insc, annees, classes] = await Promise.all([Inscription.find({ eleveId: id }).sort({ date: -1 }).lean(), Annee.find().lean(), Classe.find().lean()]);
    if (req.user.role === 'enseignant') {
      const courante = await anneeCourante(req);
      const ok = await classesAutorisees(req, courante._id);
      const i = insc.find((x) => String(x.anneeId) === String(courante._id));
      if (!i || !ok.has(String(i.classeId))) throw erreur("Cet élève n'est pas dans tes classes.", 403);
    }
    const am = mapPar(annees), cm = mapPar(classes);
    const finance = a(req, R.lireFinance);
    const paiements = finance ? await Paiement.find({ eleveId: id }).sort({ date: -1 }).lean() : [];
    const inscriptions = insc.map((i) => {
      const o = { ...i, anneeLibelle: (am.get(String(i.anneeId)) || {}).libelle, classeNom: (cm.get(String(i.classeId)) || {}).nom };
      if (finance) Object.assign(o, C.solde(cm.get(String(i.classeId)), i, paiements.filter((p) => String(p.inscriptionId) === String(i._id))));
      return o;
    });
    res.json({ eleve: e, inscriptions, paiements });
  }));

  // ------------------------------------------------------------ Inscriptions
  app.post('/api/inscriptions', exiger(R.eleves), ah(async (req, res) => {
    const b = req.body || {};
    const eleveId = idValide(String(b.eleveId || ''), 'Élève');
    const e = await Eleve.findById(eleveId).lean();
    if (!e) throw erreur('Élève introuvable.', 404);
    if (e.statut === 'sorti') throw erreur('Cet élève est marqué « sorti ». Réactive-le dans sa fiche.');
    const i = await inscrire(eleveId, b.classeId, b);
    await journaliser(nomUser(req), 'Inscription', `${e.matricule} ${nomComplet(e)}`);
    res.status(201).json(i);
  }));
  app.put('/api/inscriptions/:id', exiger(R.eleves), ah(async (req, res) => {
    const old = await Inscription.findById(idValide(req.params.id)).lean();
    if (!old) throw erreur('Inscription introuvable.', 404);
    const b = req.body || {};
    const maj = {};
    if (b.classeId && String(b.classeId) !== String(old.classeId)) {
      const c = await Classe.findById(idValide(String(b.classeId), 'Classe')).lean();
      if (!c) throw erreur('Classe introuvable.', 404);
      if (String(c.anneeId) !== String(old.anneeId)) throw erreur("La classe doit être de la même année scolaire.");
      await verifierPlace(c, old._id);
      maj.classeId = c._id;
    }
    if (b.remise !== undefined) maj.remise = montant(b.remise, 'Remise', 0);
    if (b.redoublant !== undefined) maj.redoublant = !!b.redoublant;
    res.json(await Inscription.findByIdAndUpdate(old._id, { $set: maj }, { new: true }));
  }));
  app.delete('/api/inscriptions/:id', exiger(R.eleves), ah(async (req, res) => {
    const id = idValide(req.params.id);
    if (await Paiement.exists({ inscriptionId: id, statut: 'valide' })) throw erreur('Des paiements sont enregistrés pour cette inscription : annule-les d\'abord.');
    await Inscription.deleteOne({ _id: id });
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Import CSV d'élèves
  const SEXES = { m: 'M', h: 'M', garcon: 'M', 'garçon': 'M', masculin: 'M', homme: 'M', f: 'F', fille: 'F', feminin: 'F', 'féminin': 'F', femme: 'F' };
  function lireDate(s) {
    s = String(s || '').trim();
    if (!s) return null;
    let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
    const d = m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : new Date(s);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  app.post('/api/eleves/import', exiger(R.eleves), ah(async (req, res) => {
    const lignes = Array.isArray((req.body || {}).lignes) ? req.body.lignes : [];
    if (!lignes.length) throw erreur('Aucune ligne à importer.');
    if (lignes.length > 2000) throw erreur('2000 lignes maximum par import.');
    const an = await anneeCourante(req);
    const classes = await Classe.find({ anneeId: an._id }).lean();
    const parNom = new Map(classes.map((c) => [c.nom.toLowerCase(), c]));
    const effectifs = {};
    (await Inscription.find({ anneeId: an._id }).select('classeId').lean()).forEach((i) => { effectifs[i.classeId] = (effectifs[i.classeId] || 0) + 1; });
    let crees = 0; const ignores = [];
    for (const [k, l] of lignes.entries()) {
      const num = k + 1;
      try {
        const sexe = SEXES[String(l.sexe || '').trim().toLowerCase()];
        const dn = lireDate(l.dateNaissance);
        if (dn === undefined) throw erreur('date de naissance illisible (utilise JJ/MM/AAAA)');
        const classe = l.classe ? parNom.get(String(l.classe).trim().toLowerCase()) : null;
        if (l.classe && !classe) throw erreur(`classe « ${l.classe} » introuvable cette année`);
        if (classe && classe.capacite && (effectifs[classe._id] || 0) >= classe.capacite) throw erreur(`classe ${classe.nom} pleine`);
        const d = lireEleve({ ...l, sexe, dateNaissance: dn });
        if (await Eleve.exists({ nom: d.nom, prenom: d.prenom, dateNaissance: d.dateNaissance })) throw erreur('élève déjà enregistré');
        const e = await Eleve.create({ ...d, matricule: await prochainNumero('E') });
        if (classe) { await Inscription.create({ eleveId: e._id, anneeId: an._id, classeId: classe._id }); effectifs[classe._id] = (effectifs[classe._id] || 0) + 1; }
        crees++;
      } catch (e) { ignores.push({ ligne: num, raison: e.message }); }
    }
    await journaliser(nomUser(req), "Import d'élèves", `${crees} créé(s), ${ignores.length} ignoré(s)`);
    res.json({ crees, ignores });
  }));

  app.get('/api/export/eleves', exiger(R.eleves), ah(async (req, res) => {
    const an = await anneeCourante(req);
    const [insc, classes, eleves] = await Promise.all([Inscription.find({ anneeId: an._id }).lean(), Classe.find({ anneeId: an._id }).lean(), Eleve.find().sort({ nom: 1, prenom: 1 }).lean()]);
    const im = new Map(insc.map((i) => [String(i.eleveId), i])), cm = mapPar(classes);
    envoyerCsv(res, `eleves-${an.libelle}.csv`, ['Matricule', 'Nom', 'Prénom', 'Sexe', 'Date de naissance', 'Lieu de naissance', 'Classe', 'Tuteur', 'Téléphone du tuteur', 'Statut'],
      eleves.map((e) => { const i = im.get(String(e._id)); return [e.matricule, e.nom, e.prenom, e.sexe, e.dateNaissance, e.lieuNaissance, i && cm.get(String(i.classeId)) ? cm.get(String(i.classeId)).nom : '', e.tuteurNom, e.tuteurTelephone, e.statut]; }));
  }));

  // ------------------------------------------------------------ Présences
  const aujourdhui = () => fmtJour(new Date());
  async function elevesDeClasse(classeId) {
    const insc = await Inscription.find({ classeId }).lean();
    const el = await Eleve.find({ _id: { $in: insc.map((i) => i.eleveId) }, statut: 'actif' }).sort({ nom: 1, prenom: 1 }).lean();
    return el;
  }
  app.get('/api/presences/appel', exiger(R.appel), ah(async (req, res) => {
    const classe = await verifierClasse(req, req.query.classeId);
    const date = estJour(req.query.date) ? req.query.date : aujourdhui();
    const [eleves, p] = await Promise.all([elevesDeClasse(classe._id), Presence.findOne({ classeId: classe._id, date }).lean()]);
    const em = new Map(((p && p.entrees) || []).map((x) => [String(x.eleveId), x]));
    res.json({ classe: { _id: classe._id, nom: classe.nom }, date, existe: !!p, saisiPar: p ? p.saisiPar : '', eleves: eleves.map((e) => ({ eleveId: e._id, matricule: e.matricule, nom: e.nom, prenom: e.prenom, sexe: e.sexe, statut: (em.get(String(e._id)) || {}).statut || null, motif: (em.get(String(e._id)) || {}).motif || '' })) });
  }));
  app.put('/api/presences/appel', exiger(R.appel), ah(async (req, res) => {
    const b = req.body || {};
    const classe = await verifierClasse(req, b.classeId);
    if (!estJour(b.date)) throw erreur('Date invalide.');
    if (b.date > aujourdhui()) throw erreur("Impossible de faire l'appel d'un jour à venir.");
    const eleves = await elevesDeClasse(classe._id);
    const ids = new Set(eleves.map((e) => String(e._id)));
    const entrees = (Array.isArray(b.entrees) ? b.entrees : []).filter((x) => ids.has(String(x.eleveId))).map((x) => {
      if (!STATUTS_PRESENCE.includes(x.statut)) throw erreur('Statut de présence invalide.');
      return { eleveId: x.eleveId, statut: x.statut, motif: texte(x.motif, 200) };
    });
    const p = await Presence.findOneAndUpdate({ classeId: classe._id, date: b.date }, { $set: { anneeId: classe.anneeId, entrees, saisiPar: nomUser(req) } }, { new: true, upsert: true });
    res.json({ ok: true, enregistres: p.entrees.length });
  }));
  app.get('/api/presences/eleve/:id', ah(async (req, res) => {
    const id = idValide(req.params.id);
    const an = await anneeCourante(req);
    const insc = await Inscription.findOne({ eleveId: id, anneeId: an._id }).lean();
    if (!insc) return res.json({ absent: 0, retard: 0, excuse: 0, present: 0, jours: [] });
    if (req.user.role === 'enseignant' || req.user.role === 'comptable') {
      const ok = await classesAutorisees(req, an._id);
      if (!ok || !ok.has(String(insc.classeId))) throw erreur('Accès refusé.', 403);
    }
    const ps = await Presence.find({ classeId: insc.classeId }).sort({ date: -1 }).lean();
    const out = { absent: 0, retard: 0, excuse: 0, present: 0, jours: [] };
    for (const p of ps) { const x = (p.entrees || []).find((y) => String(y.eleveId) === id); if (!x) continue; out[x.statut]++; if (x.statut !== 'present') out.jours.push({ date: p.date, statut: x.statut, motif: x.motif }); }
    res.json(out);
  }));
  app.get('/api/presences/rapport', exiger(R.appel), ah(async (req, res) => {
    const classe = await verifierClasse(req, req.query.classeId);
    const du = estJour(req.query.du) ? req.query.du : '0000-00-00', au = estJour(req.query.au) ? req.query.au : '9999-99-99';
    const [eleves, ps] = await Promise.all([elevesDeClasse(classe._id), Presence.find({ classeId: classe._id, date: { $gte: du, $lte: au } }).lean()]);
    const stats = new Map(eleves.map((e) => [String(e._id), { present: 0, absent: 0, retard: 0, excuse: 0 }]));
    for (const p of ps) for (const x of p.entrees || []) { const s = stats.get(String(x.eleveId)); if (s) s[x.statut]++; }
    res.json({ classe: { _id: classe._id, nom: classe.nom }, appels: ps.length, eleves: eleves.map((e) => ({ eleveId: e._id, matricule: e.matricule, nom: e.nom, prenom: e.prenom, ...stats.get(String(e._id)) })) });
  }));

  // ------------------------------------------------------------ Annonces
  app.get('/api/annonces', ah(async (req, res) => {
    const role = req.user.role;
    const cibles = role === 'enseignant' ? ['tous', 'enseignants'] : role === 'comptable' || role === 'secretariat' ? ['tous', 'administration'] : ['tous', 'enseignants', 'administration'];
    res.json(await Annonce.find({ cible: { $in: cibles } }).sort({ epingle: -1, date: -1 }).limit(60).lean());
  }));
  const lireAnnonce = (b) => {
    const titre = texte(b.titre, 120);
    if (!titre) throw erreur("Le titre de l'annonce est obligatoire.");
    return { titre, texte: texte(b.texte, 2000), cible: ['tous', 'enseignants', 'administration'].includes(b.cible) ? b.cible : 'tous', epingle: !!b.epingle };
  };
  app.post('/api/annonces', exiger(R.annonces), ah(async (req, res) => res.status(201).json(await Annonce.create({ ...lireAnnonce(req.body || {}), auteur: nomUser(req) }))));
  app.put('/api/annonces/:id', exiger(R.annonces), ah(async (req, res) => {
    const x = await Annonce.findByIdAndUpdate(idValide(req.params.id), { $set: lireAnnonce(req.body || {}) }, { new: true });
    if (!x) throw erreur('Annonce introuvable.', 404);
    res.json(x);
  }));
  app.delete('/api/annonces/:id', exiger(R.annonces), ah(async (req, res) => { await Annonce.deleteOne({ _id: idValide(req.params.id) }); res.json({ ok: true }); }));
};
