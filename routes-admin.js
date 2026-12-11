// routes-admin.js — comptes, tableau de bord, sauvegardes, journal
const config = require('./config');
const auth = require('./auth');
const backup = require('./backup');
const M = require('./models');
const C = require('./calculs');
const O = require('./outils');
const { ah, erreur, nomUser, idValide, texte, R, exiger, classesAutorisees } = O;
const { User, Session, Journal, ROLES, Eleve, Classe, Inscription, Enseignant, Presence, Creneau, Annonce, Paiement, Depense, Matiere, Annee, getSettings, journaliser } = M;

const publicUser = (u) => ({ _id: u._id, nom: u.nom, identifiant: u.identifiant, role: u.role, enseignantId: u.enseignantId || null, actif: u.actif, derniereConnexion: u.derniereConnexion });
const dernierAdminActif = async (exceptId) => (await User.countDocuments({ role: 'admin', actif: true, _id: { $ne: exceptId } })) === 0;

module.exports = (app) => {
  const admin = exiger(R.admin);

  // ---------------------------------------------------------------- Comptes
  async function lierEnseignant(role, enseignantId) {
    if (role !== 'enseignant') return null;
    if (!enseignantId) return null;
    const e = await Enseignant.findById(idValide(String(enseignantId), 'Enseignant')).lean();
    if (!e) throw erreur('Enseignant introuvable.', 404);
    return e._id;
  }
  app.get('/api/utilisateurs', admin, ah(async (req, res) => res.json((await User.find().sort({ nom: 1 }).lean()).map(publicUser))));
  app.post('/api/utilisateurs', admin, ah(async (req, res) => {
    const { identifiant, role, motDePasse } = req.body || {};
    const nom = texte((req.body || {}).nom, 80);
    if (!nom || !identifiant) throw erreur("Le nom et l'identifiant sont obligatoires.");
    if (!ROLES.includes(role)) throw erreur('Rôle invalide.');
    auth.controlerMotDePasse(motDePasse);
    const enseignantId = await lierEnseignant(role, req.body.enseignantId);
    const u = await User.create({ nom, identifiant: String(identifiant).trim(), role, enseignantId, ...auth.hacher(motDePasse) });
    await journaliser(nomUser(req), "Création d'un compte", `${u.identifiant} (${u.role})`);
    res.status(201).json(publicUser(u));
  }));
  app.put('/api/utilisateurs/:id', admin, ah(async (req, res) => {
    const u = await User.findById(idValide(req.params.id));
    if (!u) throw erreur('Introuvable.', 404);
    const { role, actif, motDePasse } = req.body || {};
    const nom = texte((req.body || {}).nom, 80);
    if (role !== undefined && !ROLES.includes(role)) throw erreur('Rôle invalide.');
    if (u.role === 'admin' && ((role !== undefined && role !== 'admin') || actif === false) && (await dernierAdminActif(u._id))) throw erreur('Impossible : il doit rester au moins un administrateur actif.');
    if (nom) u.nom = nom;
    if (role !== undefined) u.role = role;
    if (role !== undefined || req.body.enseignantId !== undefined) u.enseignantId = await lierEnseignant(u.role, req.body.enseignantId !== undefined ? req.body.enseignantId : u.enseignantId);
    if (actif !== undefined) u.actif = !!actif;
    if (motDePasse) { auth.controlerMotDePasse(motDePasse); Object.assign(u, auth.hacher(motDePasse)); }
    await u.save();
    if (!u.actif || motDePasse || role !== undefined) await Session.deleteMany({ userId: u._id });
    await journaliser(nomUser(req), "Modification d'un compte", `${u.identifiant} (${u.role}${u.actif ? '' : ', désactivé'}${motDePasse ? ', mot de passe changé' : ''})`);
    res.json(publicUser(u));
  }));
  app.delete('/api/utilisateurs/:id', admin, ah(async (req, res) => {
    const u = await User.findById(idValide(req.params.id));
    if (!u) throw erreur('Introuvable.', 404);
    if (String(u._id) === req.user.id) throw erreur('Tu ne peux pas supprimer ton propre compte.');
    if (u.role === 'admin' && (await dernierAdminActif(u._id))) throw erreur('Impossible : il doit rester au moins un administrateur actif.');
    await User.deleteOne({ _id: u._id }); await Session.deleteMany({ userId: u._id });
    await journaliser(nomUser(req), "Suppression d'un compte", u.identifiant);
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------------- Tableau de bord
  app.get('/api/tableau-de-bord', ah(async (req, res) => {
    const role = req.user.role;
    const s = await getSettings();
    const an = s.anneeId ? await Annee.findById(s.anneeId).lean() : null;
    const cibles = role === 'enseignant' ? ['tous', 'enseignants'] : ['tous', 'enseignants', 'administration'];
    const annonces = await Annonce.find({ cible: { $in: cibles } }).sort({ epingle: -1, date: -1 }).limit(5).lean();
    const r = { role, ecole: s.ecole, annee: an, annonces };
    if (!an) return res.json(r);
    const jour = new Date().toISOString().slice(0, 10);
    const jourSemaine = new Date().getDay(); // 0 = dimanche
    const autorisees = await classesAutorisees(req, an._id);

    if (role === 'enseignant') {
      const classes = await Classe.find({ anneeId: an._id, _id: { $in: [...(autorisees || [])] } }).sort({ nom: 1 }).lean();
      const creneaux = jourSemaine >= 1 && req.user.enseignantId ? await Creneau.find({ anneeId: an._id, enseignantId: req.user.enseignantId, jour: jourSemaine }).sort({ debut: 1 }).lean() : [];
      const [mat, cm] = [await Matiere.find().lean(), new Map(classes.map((c) => [String(c._id), c]))];
      const mm = new Map(mat.map((m) => [String(m._id), m]));
      const insc = await Inscription.find({ anneeId: an._id, classeId: { $in: classes.map((c) => c._id) } }).select('classeId').lean();
      const nb = {}; insc.forEach((i) => { nb[i.classeId] = (nb[i.classeId] || 0) + 1; });
      r.mesClasses = classes.map((c) => ({ _id: c._id, nom: c.nom, effectif: nb[c._id] || 0 }));
      r.mesCreneaux = creneaux.map((c) => ({ ...c, classeNom: cm.get(String(c.classeId)) ? cm.get(String(c.classeId)).nom : '', matiereNom: mm.get(String(c.matiereId)) ? mm.get(String(c.matiereId)).nom : '' })).filter((c) => c.classeNom);
      return res.json(r);
    }

    const [insc, classes, nbEns] = await Promise.all([Inscription.find({ anneeId: an._id }).select('eleveId classeId').lean(), Classe.find({ anneeId: an._id }).sort({ nom: 1 }).lean(), Enseignant.countDocuments({})]);
    const eleves = await Eleve.find({ _id: { $in: insc.map((i) => i.eleveId) }, statut: 'actif' }).select('sexe').lean();
    const sexe = new Map(eleves.map((e) => [String(e._id), e.sexe]));
    const actifs = insc.filter((i) => sexe.has(String(i.eleveId)));
    const parClasse = new Map(classes.map((c) => [String(c._id), { classe: c.nom, capacite: c.capacite, effectif: 0 }]));
    actifs.forEach((i) => { const o = parClasse.get(String(i.classeId)); if (o) o.effectif++; });
    r.effectifs = { total: actifs.length, garcons: actifs.filter((i) => sexe.get(String(i.eleveId)) === 'M').length, filles: actifs.filter((i) => sexe.get(String(i.eleveId)) === 'F').length, parClasse: [...parClasse.values()] };
    r.nbClasses = classes.length; r.nbEnseignants = nbEns;
    if (R.appel.includes(role)) {
      const appels = await Presence.find({ anneeId: an._id, date: jour }).lean();
      let absents = 0, retards = 0;
      appels.forEach((p) => p.entrees.forEach((x) => { if (x.statut === 'absent') absents++; else if (x.statut === 'retard') retards++; }));
      r.aujourdhui = { date: jour, appelsFaits: appels.length, absents, retards };
    }
    if (R.lireFinance.includes(role)) {
      const debutMois = new Date(); debutMois.setDate(1); debutMois.setHours(0, 0, 0, 0);
      const [pay, dep, classesF] = await Promise.all([Paiement.find({ anneeId: an._id, statut: 'valide' }).lean(), Depense.find({ date: { $gte: debutMois } }).lean(), Classe.find({ anneeId: an._id }).lean()]);
      const cm = new Map(classesF.map((c) => [String(c._id), c]));
      const parInsc = new Map(); pay.forEach((p) => { const k = String(p.inscriptionId); (parInsc.get(k) || parInsc.set(k, []).get(k)).push(p); });
      let du = 0, paye = 0; let impayes = 0;
      insc.forEach((i) => { const sd = C.solde(cm.get(String(i.classeId)), i, parInsc.get(String(i._id)) || []); du += sd.du; paye += sd.paye; if (sd.reste > 0) impayes++; });
      r.finance = { du, paye, reste: du - paye, taux: du ? Math.round((paye / du) * 100) : null, nbImpayes: impayes, recettesMois: pay.filter((p) => p.date >= debutMois).reduce((t, p) => t + p.montant, 0), depensesMois: dep.reduce((t, d) => t + d.montant, 0), devise: s.devise };
    }
    res.json(r);
  }));

  // ---------------------------------------------------------------- Sauvegardes et journal
  app.get('/api/sauvegardes', admin, ah(async (req, res) => res.json({ dossier: config.dossierSauvegardeAbs, copie: config.dossierCopieAbs, sauvegardes: backup.lister() })));
  app.post('/api/sauvegardes', admin, ah(async (req, res) => { const r = await backup.sauvegarder('manuelle'); await journaliser(nomUser(req), 'Sauvegarde manuelle', r.nom); res.status(201).json(r); }));
  app.get('/api/sauvegardes/:nom/telecharger', admin, ah(async (req, res) => res.download(backup.cheminSur(req.params.nom))));
  app.post('/api/sauvegardes/:nom/restaurer', admin, ah(async (req, res) => {
    if ((req.body || {}).confirmation !== 'RESTAURER') throw erreur('Confirmation manquante.');
    const resume = await backup.restaurer(req.params.nom);
    await journaliser(nomUser(req), "Restauration d'une sauvegarde", req.params.nom);
    res.json({ ok: true, resume });
  }));
  app.get('/api/journal', admin, ah(async (req, res) => res.json(await Journal.find().sort({ date: -1 }).limit(Math.min(Number(req.query.limite) || 200, 1000)).lean())));
};
