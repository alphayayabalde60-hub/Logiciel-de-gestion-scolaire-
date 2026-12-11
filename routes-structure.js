// routes-structure.js — paramètres, années, classes, matières, enseignants, affectations, emploi du temps
const M = require('./models');
const C = require('./calculs');
const O = require('./outils');
const { ah, erreur, nomUser, idValide, idOuNull, texte, montant, nombre, R, exiger, anneeCourante, classesAutorisees, mapPar, nomComplet } = O;
const { Settings, Annee, Classe, Matiere, Enseignant, Affectation, Inscription, Evaluation, Creneau, getSettings, journaliser } = M;

const JOURS = ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];

module.exports = (app) => {
  // ------------------------------------------------------------ Paramètres
  app.get('/api/settings', ah(async (req, res) => res.json(await getSettings())));
  app.put('/api/settings', exiger(R.admin), ah(async (req, res) => {
    const b = req.body || {};
    const seuil = nombre(b.seuilPassage);
    if (!Number.isFinite(seuil) || seuil < 0 || seuil > 20) throw erreur('Le seuil de passage doit être entre 0 et 20.');
    const periodes = (Array.isArray(b.periodes) ? b.periodes : []).map((p) => texte(p, 30)).filter(Boolean).slice(0, 6);
    if (!periodes.length) throw erreur('Indique au moins une période (trimestre, semestre…).');
    const appr = (Array.isArray(b.appreciations) ? b.appreciations : []).map((x) => ({ min: nombre(x.min), texte: texte(x.texte, 30) })).filter((x) => Number.isFinite(x.min) && x.texte);
    if (!appr.length) throw erreur('Indique au moins une appréciation.');
    const corps = {
      ecole: texte(b.ecole, 120) || 'Mon école', adresse: texte(b.adresse, 200), telephone: texte(b.telephone, 60), email: texte(b.email, 120), directeur: texte(b.directeur, 120),
      devise: texte(b.devise, 12) || 'FCFA', messageRecu: texte(b.messageRecu, 200), seuilPassage: seuil, periodes, appreciations: appr,
    };
    if (b.logo !== undefined) {
      if (b.logo && (!/^data:image\/(png|jpeg|jpg|gif|webp);base64,/.test(b.logo) || b.logo.length > 400000)) throw erreur('Logo invalide ou trop lourd (300 Ko maximum).');
      corps.logo = b.logo || '';
    }
    const s = await getSettings();
    const maj = await Settings.findByIdAndUpdate(s._id, { $set: corps }, { new: true });
    await journaliser(nomUser(req), 'Modification des paramètres');
    res.json(maj);
  }));

  // ------------------------------------------------------------ Années scolaires
  app.get('/api/annees', ah(async (req, res) => {
    const [l, s] = await Promise.all([Annee.find().sort({ libelle: -1 }).lean(), getSettings()]);
    res.json(l.map((a) => ({ ...a, active: String(a._id) === String(s.anneeId) })));
  }));
  const lireAnnee = (b) => {
    const libelle = texte(b.libelle, 30);
    if (!libelle) throw erreur("Le libellé de l'année est obligatoire (ex. 2025-2026).");
    return { libelle, debut: O.dateOuNull(b.debut, 'Date de début'), fin: O.dateOuNull(b.fin, 'Date de fin') };
  };
  app.post('/api/annees', exiger(R.structure), ah(async (req, res) => {
    const an = await Annee.create(lireAnnee(req.body || {}));
    const s = await getSettings();
    if (!s.anneeId) await Settings.updateOne({ _id: s._id }, { $set: { anneeId: an._id } });
    await journaliser(nomUser(req), "Création d'une année scolaire", an.libelle);
    res.status(201).json(an);
  }));
  app.put('/api/annees/:id', exiger(R.structure), ah(async (req, res) => {
    const an = await Annee.findByIdAndUpdate(idValide(req.params.id), { $set: lireAnnee(req.body || {}) }, { new: true });
    if (!an) throw erreur('Année introuvable.', 404);
    res.json(an);
  }));
  app.post('/api/annees/:id/activer', exiger(R.structure), ah(async (req, res) => {
    const an = await Annee.findById(idValide(req.params.id)).lean();
    if (!an) throw erreur('Année introuvable.', 404);
    const s = await getSettings();
    await Settings.updateOne({ _id: s._id }, { $set: { anneeId: an._id } });
    await journaliser(nomUser(req), "Année scolaire activée", an.libelle);
    res.json({ ok: true });
  }));
  app.delete('/api/annees/:id', exiger(R.admin), ah(async (req, res) => {
    const id = idValide(req.params.id);
    const s = await getSettings();
    if (String(s.anneeId) === id) throw erreur("Impossible de supprimer l'année active.");
    if (await Classe.exists({ anneeId: id })) throw erreur('Cette année contient des classes : supprime-les d\'abord.');
    await Annee.deleteOne({ _id: id });
    res.json({ ok: true });
  }));

  // Passage à l'année suivante : nouvelle année + classes + inscriptions (avec ou sans filtre sur la moyenne annuelle)
  app.post('/api/annees/passage', exiger(R.admin), ah(async (req, res) => {
    const b = req.body || {};
    const source = await Annee.findById(idValide(String(b.sourceAnneeId || ''), 'Année de départ')).lean();
    if (!source) throw erreur('Année de départ introuvable.', 404);
    const mappings = Array.isArray(b.mappings) ? b.mappings : [];
    if (!mappings.length) throw erreur('Indique au moins une classe à faire passer.');
    const info = lireAnnee(b);
    if (await Annee.exists({ libelle: info.libelle })) throw erreur('Cette année existe déjà.', 409);
    const reprendre = b.reprendreStructure !== false, filtrer = !!b.filtrerParMoyenne;
    const s = await getSettings();
    const nbP = s.periodes.length;
    const nouvelle = await Annee.create(info);
    const creees = new Map(); // nom -> classe
    const resume = { annee: nouvelle.libelle, classesCreees: 0, inscrits: 0, redoublants: 0, nonInscrits: [] };
    async function classeDest(nom, niveau, srcClasse) {
      const k = nom.toLowerCase();
      if (creees.has(k)) return creees.get(k);
      const c = await Classe.create({ anneeId: nouvelle._id, nom, niveau, capacite: srcClasse.capacite, frais: srcClasse.frais });
      if (reprendre) {
        const aff = await Affectation.find({ classeId: srcClasse._id }).lean();
        if (aff.length) await Affectation.insertMany(aff.map((x) => ({ anneeId: nouvelle._id, classeId: c._id, matiereId: x.matiereId, enseignantId: x.enseignantId, coefficient: x.coefficient, heuresSemaine: x.heuresSemaine })));
      }
      creees.set(k, c); resume.classesCreees++;
      return c;
    }
    for (const m of mappings) {
      const src = await Classe.findById(idValide(String(m.classeId || ''), 'Classe')).lean();
      if (!src || String(src.anneeId) !== String(source._id)) throw erreur('Une classe ne fait pas partie de l\'année de départ.');
      const versNom = texte(m.versNom, 60);
      if (!versNom) throw erreur(`Indique la classe de destination pour « ${src.nom} ».`);
      const dest = await classeDest(versNom, texte(m.versNiveau, 60), src);
      const redNom = texte(m.redoublantsVers, 60);
      const destRed = filtrer && redNom ? await classeDest(redNom, src.niveau, src) : null;
      const insc = await Inscription.find({ classeId: src._id }).lean();
      const eleves = await M.Eleve.find({ _id: { $in: insc.map((i) => i.eleveId) }, statut: 'actif' }).lean();
      const actifs = new Set(eleves.map((e) => String(e._id)));
      const lignes = insc.filter((i) => actifs.has(String(i.eleveId)));
      let moyennes = new Map();
      if (filtrer) {
        const [affs, evals] = await Promise.all([Affectation.find({ classeId: src._id }).lean(), Evaluation.find({ classeId: src._id }).lean()]);
        const r = C.calculerClasse({ eleves: lignes.map((i) => ({ _id: i.eleveId })), affectations: affs, evaluations: evals, periode: 'annee', nbPeriodes: nbP, seuil: s.seuilPassage, appreciations: s.appreciations });
        moyennes = new Map(r.lignes.map((l) => [l.eleveId, l.moyenneGenerale]));
      }
      for (const i of lignes) {
        const moy = moyennes.get(String(i.eleveId));
        const redouble = filtrer && moy !== null && moy !== undefined && moy < s.seuilPassage;
        if (redouble && !destRed) { resume.nonInscrits.push(nomComplet(eleves.find((e) => String(e._id) === String(i.eleveId)))); continue; }
        await Inscription.create({ eleveId: i.eleveId, anneeId: nouvelle._id, classeId: (redouble ? destRed : dest)._id, redoublant: redouble });
        if (redouble) resume.redoublants++; else resume.inscrits++;
      }
    }
    await journaliser(nomUser(req), "Passage à l'année suivante", `${source.libelle} → ${nouvelle.libelle}`);
    res.status(201).json({ ...resume, anneeId: nouvelle._id });
  }));

  // ------------------------------------------------------------ Classes
  function lireFrais(v) {
    return (Array.isArray(v) ? v : []).slice(0, 12).map((f) => ({ libelle: texte(f.libelle, 60), montant: montant(f.montant, 'Montant des frais') })).filter((f) => f.libelle);
  }
  app.get('/api/classes', ah(async (req, res) => {
    const an = await anneeCourante(req);
    const autorise = await classesAutorisees(req, an._id);
    let l = await Classe.find({ anneeId: an._id }).sort({ niveau: 1, nom: 1 }).lean();
    if (autorise) l = l.filter((c) => autorise.has(String(c._id)));
    const [insc, ens, aff] = await Promise.all([
      Inscription.find({ anneeId: an._id }).select('classeId eleveId').lean(), Enseignant.find().select('nom prenom').lean(), Affectation.find({ anneeId: an._id }).select('classeId').lean(),
    ]);
    const em = mapPar(ens);
    const effectif = {}, nbMat = {};
    insc.forEach((i) => { effectif[i.classeId] = (effectif[i.classeId] || 0) + 1; });
    aff.forEach((x) => { nbMat[x.classeId] = (nbMat[x.classeId] || 0) + 1; });
    const voirFrais = R.lireFinance.includes(req.user.role) || req.user.role === 'secretariat';
    res.json(l.map((c) => ({ ...c, frais: voirFrais ? c.frais : undefined, effectif: effectif[c._id] || 0, nbMatieres: nbMat[c._id] || 0, titulaireNom: c.titulaireId && em.get(String(c.titulaireId)) ? nomComplet(em.get(String(c.titulaireId))) : '' })));
  }));
  async function lireClasse(b, anneeId, exceptId) {
    const nom = texte(b.nom, 60);
    if (!nom) throw erreur('Le nom de la classe est obligatoire.');
    const dup = await Classe.findOne({ anneeId, nom: new RegExp(`^${O.echapper(nom)}$`, 'i'), ...(exceptId ? { _id: { $ne: exceptId } } : {}) }).lean();
    if (dup) throw erreur('Une classe porte déjà ce nom cette année.', 409);
    const cap = b.capacite === '' || b.capacite === undefined ? 0 : nombre(b.capacite);
    if (!Number.isFinite(cap) || cap < 0) throw erreur('Capacité invalide.');
    return { nom, niveau: texte(b.niveau, 60), capacite: Math.round(cap), titulaireId: idOuNull(b.titulaireId, 'Titulaire'), frais: lireFrais(b.frais) };
  }
  app.post('/api/classes', exiger(R.structure), ah(async (req, res) => {
    const an = await anneeCourante(req);
    const c = await Classe.create({ ...(await lireClasse(req.body || {}, an._id)), anneeId: an._id });
    await journaliser(nomUser(req), 'Création de classe', c.nom);
    res.status(201).json(c);
  }));
  app.put('/api/classes/:id', exiger(R.structure), ah(async (req, res) => {
    const old = await Classe.findById(idValide(req.params.id)).lean();
    if (!old) throw erreur('Classe introuvable.', 404);
    const c = await Classe.findByIdAndUpdate(old._id, { $set: await lireClasse(req.body || {}, old.anneeId, old._id) }, { new: true });
    res.json(c);
  }));
  app.delete('/api/classes/:id', exiger(R.structure), ah(async (req, res) => {
    const id = idValide(req.params.id);
    const [i, a, e, c] = await Promise.all([Inscription.exists({ classeId: id }), Affectation.exists({ classeId: id }), Evaluation.exists({ classeId: id }), Creneau.exists({ classeId: id })]);
    if (i || e) throw erreur('Cette classe contient des élèves ou des notes : elle ne peut pas être supprimée.');
    await Promise.all([Affectation.deleteMany({ classeId: id }), Creneau.deleteMany({ classeId: id })]);
    await Classe.deleteOne({ _id: id });
    res.json({ ok: true, retire: { matieres: !!a, creneaux: !!c } });
  }));

  // ------------------------------------------------------------ Matières
  app.get('/api/matieres', ah(async (req, res) => res.json(await Matiere.find().sort({ nom: 1 }).lean())));
  const lireMatiere = (b) => { const nom = texte(b.nom, 80); if (!nom) throw erreur('Le nom de la matière est obligatoire.'); return { nom, code: texte(b.code, 12) }; };
  app.post('/api/matieres', exiger(R.structure), ah(async (req, res) => res.status(201).json(await Matiere.create(lireMatiere(req.body || {})))));
  app.put('/api/matieres/:id', exiger(R.structure), ah(async (req, res) => {
    const m = await Matiere.findByIdAndUpdate(idValide(req.params.id), { $set: lireMatiere(req.body || {}) }, { new: true });
    if (!m) throw erreur('Matière introuvable.', 404);
    res.json(m);
  }));
  app.delete('/api/matieres/:id', exiger(R.structure), ah(async (req, res) => {
    const id = idValide(req.params.id);
    if ((await Affectation.exists({ matiereId: id })) || (await Evaluation.exists({ matiereId: id }))) throw erreur('Cette matière est utilisée (classes ou notes) : suppression impossible.');
    await Matiere.deleteOne({ _id: id });
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Enseignants
  app.get('/api/enseignants', ah(async (req, res) => {
    const l = await Enseignant.find().sort({ nom: 1, prenom: 1 }).lean();
    const voir = R.structure.includes(req.user.role) || req.user.role === 'secretariat';
    res.json(voir ? l : l.map(({ telephone, email, ...x }) => x));
  }));
  function lireEns(b) {
    const nom = texte(b.nom, 80);
    if (!nom) throw erreur("Le nom de l'enseignant est obligatoire.");
    return { nom, prenom: texte(b.prenom, 80), sexe: ['M', 'F'].includes(b.sexe) ? b.sexe : '', telephone: texte(b.telephone, 40), email: texte(b.email, 120), specialite: texte(b.specialite, 80), actif: b.actif !== false };
  }
  app.post('/api/enseignants', exiger(R.structure), ah(async (req, res) => res.status(201).json(await Enseignant.create(lireEns(req.body || {})))));
  app.put('/api/enseignants/:id', exiger(R.structure), ah(async (req, res) => {
    const e = await Enseignant.findByIdAndUpdate(idValide(req.params.id), { $set: lireEns(req.body || {}) }, { new: true });
    if (!e) throw erreur('Enseignant introuvable.', 404);
    res.json(e);
  }));
  app.delete('/api/enseignants/:id', exiger(R.structure), ah(async (req, res) => {
    const id = idValide(req.params.id);
    const [a, c, t, u] = await Promise.all([Affectation.exists({ enseignantId: id }), Creneau.exists({ enseignantId: id }), Classe.exists({ titulaireId: id }), M.User.exists({ enseignantId: id })]);
    if (a || c || t || u) throw erreur("Cet enseignant est utilisé (cours, titulaire ou compte). Désactive-le plutôt que de le supprimer.");
    await Enseignant.deleteOne({ _id: id });
    res.json({ ok: true });
  }));
  // Charge de travail d'un enseignant (année active)
  app.get('/api/enseignants/:id/charge', exiger(R.structure), ah(async (req, res) => {
    const an = await anneeCourante(req);
    const id = idValide(req.params.id);
    const [aff, classes, mats] = await Promise.all([Affectation.find({ anneeId: an._id, enseignantId: id }).lean(), Classe.find({ anneeId: an._id }).lean(), Matiere.find().lean()]);
    const cm = mapPar(classes), mm = mapPar(mats);
    res.json(aff.map((x) => ({ classe: (cm.get(String(x.classeId)) || {}).nom, matiere: (mm.get(String(x.matiereId)) || {}).nom, heuresSemaine: x.heuresSemaine, coefficient: x.coefficient })));
  }));

  // ------------------------------------------------------------ Affectations (matières d'une classe)
  app.get('/api/affectations', ah(async (req, res) => {
    const an = await anneeCourante(req);
    const filtre = { anneeId: an._id };
    if (req.query.classeId) filtre.classeId = idValide(String(req.query.classeId), 'Classe');
    let l = await Affectation.find(filtre).lean();
    const autorise = await classesAutorisees(req, an._id);
    if (autorise) l = l.filter((x) => autorise.has(String(x.classeId)));
    const [mats, ens] = await Promise.all([Matiere.find().lean(), Enseignant.find().lean()]);
    const mm = mapPar(mats), em = mapPar(ens);
    res.json(l.map((x) => ({ ...x, matiereNom: (mm.get(String(x.matiereId)) || {}).nom, enseignantNom: x.enseignantId && em.get(String(x.enseignantId)) ? nomComplet(em.get(String(x.enseignantId))) : '' })).sort((p, q) => (p.matiereNom || '').localeCompare(q.matiereNom || '')));
  }));
  app.put('/api/affectations', exiger(R.structure), ah(async (req, res) => {
    const b = req.body || {};
    const classe = await Classe.findById(idValide(String(b.classeId || ''), 'Classe')).lean();
    if (!classe) throw erreur('Classe introuvable.', 404);
    const matiereId = idValide(String(b.matiereId || ''), 'Matière');
    if (!(await Matiere.exists({ _id: matiereId }))) throw erreur('Matière introuvable.', 404);
    const coef = b.coefficient === '' || b.coefficient === undefined ? 1 : nombre(b.coefficient);
    const h = b.heuresSemaine === '' || b.heuresSemaine === undefined ? 0 : nombre(b.heuresSemaine);
    if (!Number.isFinite(coef) || coef < 0 || coef > 20) throw erreur('Coefficient invalide.');
    if (!Number.isFinite(h) || h < 0 || h > 60) throw erreur("Nombre d'heures invalide.");
    const ensId = idOuNull(b.enseignantId, 'Enseignant');
    if (ensId && !(await Enseignant.exists({ _id: ensId }))) throw erreur('Enseignant introuvable.', 404);
    const a = await Affectation.findOneAndUpdate({ classeId: classe._id, matiereId }, { $set: { anneeId: classe.anneeId, enseignantId: ensId, coefficient: coef, heuresSemaine: h } }, { new: true, upsert: true });
    res.json(a);
  }));
  app.delete('/api/affectations/:id', exiger(R.structure), ah(async (req, res) => {
    const a = await Affectation.findById(idValide(req.params.id)).lean();
    if (!a) throw erreur('Introuvable.', 404);
    if (await Evaluation.exists({ classeId: a.classeId, matiereId: a.matiereId })) throw erreur('Des notes existent pour cette matière dans cette classe : retrait impossible.');
    await Creneau.deleteMany({ classeId: a.classeId, matiereId: a.matiereId });
    await Affectation.deleteOne({ _id: a._id });
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Emploi du temps
  async function decrireCreneaux(l) {
    const [classes, mats, ens] = await Promise.all([Classe.find().select('nom').lean(), Matiere.find().lean(), Enseignant.find().lean()]);
    const cm = mapPar(classes), mm = mapPar(mats), em = mapPar(ens);
    return l.map((x) => ({ ...x, classeNom: (cm.get(String(x.classeId)) || {}).nom, matiereNom: (mm.get(String(x.matiereId)) || {}).nom, enseignantNom: x.enseignantId && em.get(String(x.enseignantId)) ? nomComplet(em.get(String(x.enseignantId))) : '' }));
  }
  app.get('/api/creneaux', ah(async (req, res) => {
    const an = await anneeCourante(req);
    const filtre = { anneeId: an._id };
    if (req.user.role === 'enseignant') filtre.enseignantId = req.user.enseignantId || '000000000000000000000000';
    else if (req.query.enseignantId) filtre.enseignantId = idValide(String(req.query.enseignantId), 'Enseignant');
    if (req.query.classeId) filtre.classeId = idValide(String(req.query.classeId), 'Classe');
    const l = await Creneau.find(filtre).sort({ jour: 1, debut: 1 }).lean();
    res.json(await decrireCreneaux(l));
  }));
  async function lireCreneau(b, exceptId) {
    const classe = await Classe.findById(idValide(String(b.classeId || ''), 'Classe')).lean();
    if (!classe) throw erreur('Classe introuvable.', 404);
    const matiereId = idValide(String(b.matiereId || ''), 'Matière');
    const aff = await Affectation.findOne({ classeId: classe._id, matiereId }).lean();
    if (!aff) throw erreur("Cette matière n'est pas enseignée dans cette classe : ajoute-la d'abord dans la fiche de la classe.");
    const jour = nombre(b.jour);
    if (!Number.isInteger(jour) || jour < 1 || jour > 6) throw erreur('Jour invalide.');
    const debut = texte(b.debut, 5), fin = texte(b.fin, 5);
    if (!C.HEURE.test(debut) || !C.HEURE.test(fin)) throw erreur('Heures invalides (format 08:00).');
    if (debut >= fin) throw erreur("L'heure de fin doit être après l'heure de début.");
    const enseignantId = b.enseignantId ? idValide(String(b.enseignantId), 'Enseignant') : aff.enseignantId ? String(aff.enseignantId) : null;
    const c = { _id: exceptId, anneeId: classe.anneeId, classeId: classe._id, matiereId, enseignantId, jour, debut, fin, salle: texte(b.salle, 30) };
    const exist = await Creneau.find({ anneeId: classe.anneeId, jour }).lean();
    const cf = C.conflits(c, exist);
    if (cf.length) {
      const [cl, en] = await Promise.all([Classe.find().select('nom').lean(), Enseignant.find().lean()]);
      const cm = mapPar(cl), em = mapPar(en);
      const msg = cf.map(({ type, existant: e }) => {
        const quoi = `${JOURS[e.jour]} de ${e.debut} à ${e.fin}`;
        if (type === 'classe') return `la classe ${(cm.get(String(e.classeId)) || {}).nom} a déjà un cours le ${quoi}`;
        if (type === 'enseignant') return `${nomComplet(em.get(String(e.enseignantId)) || {})} enseigne déjà en ${(cm.get(String(e.classeId)) || {}).nom} le ${quoi}`;
        return `la salle ${e.salle} est déjà prise par ${(cm.get(String(e.classeId)) || {}).nom} le ${quoi}`;
      });
      throw erreur(`Conflit d'horaire : ${[...new Set(msg)].join(' ; ')}.`, 409);
    }
    delete c._id;
    return c;
  }
  app.post('/api/creneaux', exiger(R.structure), ah(async (req, res) => res.status(201).json(await Creneau.create(await lireCreneau(req.body || {})))));
  app.put('/api/creneaux/:id', exiger(R.structure), ah(async (req, res) => {
    const id = idValide(req.params.id);
    const c = await Creneau.findByIdAndUpdate(id, { $set: await lireCreneau(req.body || {}, id) }, { new: true });
    if (!c) throw erreur('Créneau introuvable.', 404);
    res.json(c);
  }));
  app.delete('/api/creneaux/:id', exiger(R.structure), ah(async (req, res) => { await Creneau.deleteOne({ _id: idValide(req.params.id) }); res.json({ ok: true }); }));
};
module.exports.JOURS = JOURS;
