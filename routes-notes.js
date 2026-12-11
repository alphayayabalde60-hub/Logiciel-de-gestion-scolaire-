// routes-notes.js — évaluations, notes, bulletins
const M = require('./models');
const C = require('./calculs');
const O = require('./outils');
const { ah, erreur, nomUser, idValide, texte, nombre, R, exiger, anneeCourante, verifierClasse, mapPar, nomComplet, dateOuNull } = O;
const { Evaluation, Affectation, Inscription, Eleve, Matiere, Enseignant, Presence, Observation, Classe, getSettings, journaliser, TYPES_EVAL } = M;

module.exports = (app) => {
  async function elevesDeClasse(classeId) {
    const insc = await Inscription.find({ classeId }).lean();
    return Eleve.find({ _id: { $in: insc.map((i) => i.eleveId) }, statut: 'actif' }).sort({ nom: 1, prenom: 1 }).lean();
  }
  // Droit de saisie : admin/direction partout ; enseignant seulement pour ses matières dans la classe
  async function peutNoter(req, classeId, matiereId) {
    if (R.structure.includes(req.user.role)) return true;
    if (req.user.role !== 'enseignant' || !req.user.enseignantId) return false;
    return !!(await Affectation.exists({ classeId, matiereId, enseignantId: req.user.enseignantId }));
  }
  async function peutLire(req, classeId, matiereId) {
    if (['admin', 'direction', 'secretariat'].includes(req.user.role)) return true;
    return peutNoter(req, classeId, matiereId);
  }
  const lirePeriode = (v, nb) => { const p = nombre(v); if (!Number.isInteger(p) || p < 0 || p >= nb) throw erreur('Période invalide.'); return p; };

  // ------------------------------------------------------------ Évaluations et grille de notes
  app.get('/api/evaluations/grille', exiger(R.bulletins), ah(async (req, res) => {
    const classe = await Classe.findById(idValide(String(req.query.classeId || ''), 'Classe')).lean();
    if (!classe) throw erreur('Classe introuvable.', 404);
    const matiereId = idValide(String(req.query.matiereId || ''), 'Matière');
    if (!(await peutLire(req, classe._id, matiereId))) throw erreur("Tu n'as pas accès aux notes de cette matière dans cette classe.", 403);
    const s = await getSettings();
    const periode = lirePeriode(req.query.periode, s.periodes.length);
    const [evals, eleves, aff] = await Promise.all([
      Evaluation.find({ classeId: classe._id, matiereId, periode }).sort({ date: 1, createdAt: 1 }).lean(),
      elevesDeClasse(classe._id), Affectation.findOne({ classeId: classe._id, matiereId }).lean(),
    ]);
    evals.forEach((e) => { e._idx = C.indexerNotes(e); });
    res.json({
      classe: { _id: classe._id, nom: classe.nom }, periode, periodeLibelle: s.periodes[periode], coefficient: aff ? aff.coefficient : null, peutSaisir: await peutNoter(req, classe._id, matiereId),
      evaluations: evals.map(({ _idx, notes, ...e }) => e),
      eleves: eleves.map((el) => {
        const notes = {};
        evals.forEach((e) => { const n = e._idx.get(String(el._id)); notes[e._id] = n ? { valeur: n.valeur, absent: !!n.absent } : { valeur: null, absent: false }; });
        const m = C.moyenneMatiere(evals, el._id);
        return { eleveId: el._id, matricule: el.matricule, nom: el.nom, prenom: el.prenom, notes, moyenne: C.arrondi(m) };
      }),
    });
  }));

  async function lireEval(b, classe, nbPeriodes) {
    const titre = texte(b.titre, 80);
    if (!titre) throw erreur("Donne un titre à l'évaluation (ex. Devoir 1).");
    const bareme = b.bareme === '' || b.bareme === undefined ? 20 : nombre(b.bareme);
    const poids = b.poids === '' || b.poids === undefined ? 1 : nombre(b.poids);
    if (!Number.isFinite(bareme) || bareme < 1 || bareme > 1000) throw erreur('Barème invalide.');
    if (!Number.isFinite(poids) || poids < 0 || poids > 100) throw erreur('Poids invalide.');
    return { titre, type: TYPES_EVAL.includes(b.type) ? b.type : 'devoir', date: dateOuNull(b.date, 'Date') || new Date(), bareme, poids };
  }

  app.post('/api/evaluations', exiger(R.bulletins), ah(async (req, res) => {
    const b = req.body || {};
    const classe = await Classe.findById(idValide(String(b.classeId || ''), 'Classe')).lean();
    if (!classe) throw erreur('Classe introuvable.', 404);
    const matiereId = idValide(String(b.matiereId || ''), 'Matière');
    if (!(await peutNoter(req, classe._id, matiereId))) throw erreur("Tu ne peux pas saisir de notes pour cette matière dans cette classe.", 403);
    if (!(await Affectation.exists({ classeId: classe._id, matiereId }))) throw erreur("Cette matière n'est pas enseignée dans cette classe.");
    const s = await getSettings();
    const ev = await Evaluation.create({ ...(await lireEval(b, classe)), anneeId: classe.anneeId, classeId: classe._id, matiereId, periode: lirePeriode(b.periode, s.periodes.length), notes: [], saisiPar: nomUser(req) });
    res.status(201).json(ev);
  }));

  app.put('/api/evaluations/:id', exiger(R.bulletins), ah(async (req, res) => {
    const ev = await Evaluation.findById(idValide(req.params.id)).lean();
    if (!ev) throw erreur('Évaluation introuvable.', 404);
    if (!(await peutNoter(req, ev.classeId, ev.matiereId))) throw erreur('Modification non autorisée.', 403);
    const b = req.body || {};
    const maj = await lireEval({ titre: b.titre ?? ev.titre, type: b.type ?? ev.type, date: b.date ?? ev.date, bareme: b.bareme ?? ev.bareme, poids: b.poids ?? ev.poids });
    if (Array.isArray(b.notes)) {
      const ids = new Set((await elevesDeClasse(ev.classeId)).map((e) => String(e._id)));
      const notes = [];
      for (const n of b.notes) {
        if (!ids.has(String(n.eleveId))) continue;
        const absent = !!n.absent;
        let valeur = null;
        if (!absent && n.valeur !== null && n.valeur !== '' && n.valeur !== undefined) {
          valeur = nombre(n.valeur);
          if (!Number.isFinite(valeur) || valeur < 0 || valeur > maj.bareme) throw erreur(`Note invalide : elle doit être entre 0 et ${maj.bareme}.`);
          valeur = Math.round(valeur * 100) / 100;
        }
        notes.push({ eleveId: n.eleveId, valeur, absent });
      }
      maj.notes = notes;
    }
    maj.saisiPar = nomUser(req);
    res.json(await Evaluation.findByIdAndUpdate(ev._id, { $set: maj }, { new: true }));
  }));

  app.delete('/api/evaluations/:id', exiger(R.bulletins), ah(async (req, res) => {
    const ev = await Evaluation.findById(idValide(req.params.id)).lean();
    if (!ev) throw erreur('Évaluation introuvable.', 404);
    if (!(await peutNoter(req, ev.classeId, ev.matiereId))) throw erreur('Suppression non autorisée.', 403);
    await Evaluation.deleteOne({ _id: ev._id });
    await journaliser(nomUser(req), "Suppression d'une évaluation", ev.titre);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Bulletins
  const infoEcole = (s) => ({ ecole: s.ecole, adresse: s.adresse, telephone: s.telephone, email: s.email, directeur: s.directeur, logo: s.logo, seuilPassage: s.seuilPassage, periodes: s.periodes });

  async function calculClasse(classe, periodeParam) {
    const s = await getSettings();
    const periode = periodeParam === 'annee' ? 'annee' : lirePeriode(periodeParam, s.periodes.length);
    const [eleves, affs, evals, mats, ens] = await Promise.all([
      elevesDeClasse(classe._id), Affectation.find({ classeId: classe._id }).lean(), Evaluation.find({ classeId: classe._id }).lean(), Matiere.find().lean(), Enseignant.find().lean(),
    ]);
    const mm = mapPar(mats), em = mapPar(ens);
    const r = C.calculerClasse({ eleves, affectations: affs, evaluations: evals, periode, nbPeriodes: s.periodes.length, seuil: s.seuilPassage, appreciations: s.appreciations });
    const em2 = mapPar(eleves);
    const matieres = r.matieres.map((m) => {
      const af = affs.find((x) => String(x.matiereId) === m.matiereId);
      return { ...m, nom: (mm.get(m.matiereId) || {}).nom, enseignantNom: af && af.enseignantId && em.get(String(af.enseignantId)) ? nomComplet(em.get(String(af.enseignantId))) : '' };
    }).sort((p, q) => (p.nom || '').localeCompare(q.nom || ''));
    const lignes = r.lignes.map((l) => { const e = em2.get(l.eleveId); return { ...l, matricule: e.matricule, nom: e.nom, prenom: e.prenom, sexe: e.sexe, dateNaissance: e.dateNaissance, lieuNaissance: e.lieuNaissance }; });
    return { settings: s, periode, periodeLibelle: periode === 'annee' ? 'Année complète' : s.periodes[periode], matieres, lignes, stats: { effectif: r.effectif, notes: r.notes, moyenneClasse: r.moyenneClasse, plusForte: r.plusForte, plusFaible: r.plusFaible, reussite: r.reussite } };
  }
  async function absencesClasse(classeId) {
    const ps = await Presence.find({ classeId }).lean();
    const out = {};
    for (const p of ps) for (const x of p.entrees || []) { const o = (out[x.eleveId] ||= { absent: 0, retard: 0, excuse: 0 }); if (x.statut !== 'present') o[x.statut]++; }
    return out;
  }
  const cleObs = (periode) => (periode === 'annee' ? -1 : periode);

  app.get('/api/bulletins/classe', exiger(R.bulletins), ah(async (req, res) => {
    const classe = await verifierClasse(req, req.query.classeId);
    const an = await M.Annee.findById(classe.anneeId).lean();
    const calc = await calculClasse(classe, String(req.query.periode ?? '0'));
    const obs = await Observation.find({ anneeId: classe.anneeId, periode: cleObs(calc.periode) }).lean();
    const titulaire = classe.titulaireId ? await Enseignant.findById(classe.titulaireId).lean() : null;
    const { settings, ...reste } = calc;
    res.json({ ...reste, ecole: infoEcole(settings), annee: an.libelle, classe: { _id: classe._id, nom: classe.nom, niveau: classe.niveau, titulaireNom: titulaire ? nomComplet(titulaire) : '' }, observations: Object.fromEntries(obs.map((o) => [o.eleveId, { texte: o.texte, conduite: o.conduite }])), absences: await absencesClasse(classe._id) });
  }));

  app.get('/api/bulletins/eleve/:id', exiger(R.bulletins), ah(async (req, res) => {
    const an = await anneeCourante(req);
    const insc = await Inscription.findOne({ eleveId: idValide(req.params.id), anneeId: an._id }).lean();
    if (!insc) throw erreur("Cet élève n'est pas inscrit cette année.", 404);
    const classe = await verifierClasse(req, insc.classeId);
    const calc = await calculClasse(classe, String(req.query.periode ?? '0'));
    const ligne = calc.lignes.find((l) => l.eleveId === String(insc.eleveId));
    if (!ligne) throw erreur('Élève introuvable dans la classe.', 404);
    const [o, abs, titulaire] = await Promise.all([
      Observation.findOne({ eleveId: insc.eleveId, anneeId: an._id, periode: cleObs(calc.periode) }).lean(), absencesClasse(classe._id), classe.titulaireId ? Enseignant.findById(classe.titulaireId).lean() : null,
    ]);
    const { settings, lignes, ...reste } = calc;
    res.json({ ...reste, ecole: infoEcole(settings), annee: an.libelle, classe: { _id: classe._id, nom: classe.nom, niveau: classe.niveau, titulaireNom: titulaire ? nomComplet(titulaire) : '' }, ligne, observation: o ? { texte: o.texte, conduite: o.conduite } : { texte: '', conduite: '' }, absences: abs[String(insc.eleveId)] || { absent: 0, retard: 0, excuse: 0 } });
  }));

  app.put('/api/bulletins/observation', exiger(R.bulletins), ah(async (req, res) => {
    const b = req.body || {};
    const an = await anneeCourante(req);
    const insc = await Inscription.findOne({ eleveId: idValide(String(b.eleveId || ''), 'Élève'), anneeId: an._id }).lean();
    if (!insc) throw erreur("Cet élève n'est pas inscrit cette année.", 404);
    const classe = await verifierClasse(req, insc.classeId);
    if (req.user.role === 'enseignant' && String(classe.titulaireId) !== String(req.user.enseignantId)) throw erreur('Seul le professeur titulaire peut écrire les observations du bulletin.', 403);
    const periode = b.periode === 'annee' ? -1 : lirePeriode(b.periode, (await getSettings()).periodes.length);
    const o = await Observation.findOneAndUpdate({ eleveId: insc.eleveId, anneeId: an._id, periode }, { $set: { texte: texte(b.texte, 300), conduite: texte(b.conduite, 40) } }, { new: true, upsert: true });
    res.json(o);
  }));
};
