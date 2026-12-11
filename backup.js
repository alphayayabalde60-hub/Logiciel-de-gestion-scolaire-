// backup.js — sauvegarde et restauration complètes de la base (fichiers JSON)
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { EJSON } = mongoose.mongo.BSON;
const config = require('./config');
const M = require('./models');

// Collections sauvegardées (les sessions et le journal ne le sont pas / le journal oui)
const COLLECTIONS = {
  settings: M.Settings, annees: M.Annee, classes: M.Classe, matieres: M.Matiere, enseignants: M.Enseignant, affectations: M.Affectation,
  eleves: M.Eleve, inscriptions: M.Inscription, presences: M.Presence, evaluations: M.Evaluation, observations: M.Observation,
  paiements: M.Paiement, depenses: M.Depense, creneaux: M.Creneau, annonces: M.Annonce, counters: M.Counter, users: M.User, journal: M.Journal,
};
const MOTIF = /^sauvegarde-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:-[a-z]+)?\.json$/;

const dossier = () => {
  fs.mkdirSync(config.dossierSauvegardeAbs, { recursive: true });
  return config.dossierSauvegardeAbs;
};

const pad = (n) => String(n).padStart(2, '0');
function horodatage(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function lister() {
  const dir = dossier();
  return fs
    .readdirSync(dir)
    .filter((f) => MOTIF.test(f))
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { nom: f, taille: st.size, date: st.mtime };
    })
    .sort((a, b) => (a.nom < b.nom ? 1 : -1));
}

function nettoyer() {
  const toutes = lister();
  toutes.slice(config.sauvegardesConservees).forEach((s) => {
    try { fs.unlinkSync(path.join(dossier(), s.nom)); } catch (e) { /* ignoré */ }
  });
}

// raison : 'auto', 'manuelle', 'avant' (avant une restauration)
async function sauvegarder(raison = 'manuelle') {
  const donnees = { version: 1, date: new Date().toISOString(), collections: {} };
  for (const [nom, Model] of Object.entries(COLLECTIONS)) donnees.collections[nom] = await Model.find().lean();
  const nom = `sauvegarde-${horodatage()}-${raison}.json`;
  const fichier = path.join(dossier(), nom);
  fs.writeFileSync(fichier, EJSON.stringify(donnees, { relaxed: false }));
  if (config.dossierCopieAbs) {
    try {
      fs.mkdirSync(config.dossierCopieAbs, { recursive: true });
      fs.copyFileSync(fichier, path.join(config.dossierCopieAbs, nom));
    } catch (e) {
      console.error('Copie de la sauvegarde impossible vers', config.dossierCopieAbs, ':', e.message);
    }
  }
  nettoyer();
  return { nom, taille: fs.statSync(fichier).size };
}

function cheminSur(nom) {
  if (!MOTIF.test(nom || '')) {
    const e = new Error('Nom de sauvegarde invalide.');
    e.status = 400;
    throw e;
  }
  const p = path.join(dossier(), nom);
  if (!fs.existsSync(p)) {
    const e = new Error('Sauvegarde introuvable.');
    e.status = 404;
    throw e;
  }
  return p;
}

async function restaurer(nom) {
  const p = cheminSur(nom);
  const donnees = EJSON.parse(fs.readFileSync(p, 'utf8'));
  if (!donnees || !donnees.collections) {
    const e = new Error('Fichier de sauvegarde invalide.');
    e.status = 400;
    throw e;
  }
  await sauvegarder('avant'); // filet de sécurité
  const resume = {};
  for (const [cle, Model] of Object.entries(COLLECTIONS)) {
    if (cle === 'journal') continue; // le journal n'est jamais « remonté dans le temps » : il garde la trace de la restauration
    const docs = donnees.collections[cle] || [];
    await Model.deleteMany({});
    if (docs.length) await Model.insertMany(docs, { ordered: true });
    resume[cle] = docs.length;
  }
  await M.Session.deleteMany({}); // tout le monde doit se reconnecter
  return resume;
}

let minuterie = null;
// Sauvegarde au démarrage (si la dernière date de plus de 12 h) puis toutes les 24 h
async function demarrerAuto() {
  const derniere = lister().find((s) => /-auto\.json$/.test(s.nom));
  if (!derniere || Date.now() - new Date(derniere.date).getTime() > 12 * 3600 * 1000) {
    try { await sauvegarder('auto'); } catch (e) { console.error('Sauvegarde auto :', e.message); }
  }
  minuterie = setInterval(() => sauvegarder('auto').catch((e) => console.error('Sauvegarde auto :', e.message)), 24 * 3600 * 1000);
  minuterie.unref();
}

module.exports = { sauvegarder, restaurer, lister, cheminSur, demarrerAuto, MOTIF };
