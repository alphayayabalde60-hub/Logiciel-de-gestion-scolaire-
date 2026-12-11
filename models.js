// models.js — schémas MongoDB (Mongoose) du logiciel de gestion scolaire
const mongoose = require('mongoose');
const { Schema, model } = mongoose;
const Id = Schema.Types.ObjectId;

const ROLES = ['admin', 'direction', 'secretariat', 'comptable', 'enseignant'];
const MODES = ['especes', 'mobile', 'virement', 'cheque'];
const STATUTS_PRESENCE = ['present', 'absent', 'retard', 'excuse'];
const TYPES_EVAL = ['devoir', 'interrogation', 'composition', 'autre'];

const Settings = model('Settings', new Schema({
  ecole: { type: String, default: 'Mon école', trim: true, maxlength: 120 },
  adresse: { type: String, default: '', maxlength: 200 },
  telephone: { type: String, default: '', maxlength: 60 },
  email: { type: String, default: '', maxlength: 120 },
  directeur: { type: String, default: '', maxlength: 120 },
  devise: { type: String, default: 'FCFA', maxlength: 12 },
  logo: { type: String, default: '' },
  anneeId: { type: Id, default: null },
  seuilPassage: { type: Number, default: 10 },
  periodes: { type: [String], default: ['Trimestre 1', 'Trimestre 2', 'Trimestre 3'] },
  appreciations: { type: [{ _id: false, min: Number, texte: String }], default: [
    { min: 16, texte: 'Excellent' }, { min: 14, texte: 'Très bien' }, { min: 12, texte: 'Bien' },
    { min: 10, texte: 'Passable' }, { min: 0, texte: 'Insuffisant' }] },
  messageRecu: { type: String, default: 'Merci. Les frais payés ne sont pas remboursables.', maxlength: 200 },
}, { timestamps: true }));

const Counter = model('Counter', new Schema({ _id: String, seq: { type: Number, default: 0 } }));

const Annee = model('Annee', new Schema({
  libelle: { type: String, required: true, trim: true, unique: true, maxlength: 30 }, // 2025-2026
  debut: { type: Date, default: null }, fin: { type: Date, default: null },
}, { timestamps: true }));

const Classe = model('Classe', new Schema({
  anneeId: { type: Id, required: true, index: true },
  nom: { type: String, required: true, trim: true, maxlength: 60 },
  niveau: { type: String, default: '', trim: true, maxlength: 60 },
  capacite: { type: Number, default: 0, min: 0 },
  titulaireId: { type: Id, default: null },
  frais: { type: [{ _id: false, libelle: { type: String, trim: true, maxlength: 60 }, montant: { type: Number, min: 0 } }], default: [] },
}, { timestamps: true }));

const Matiere = model('Matiere', new Schema({
  nom: { type: String, required: true, trim: true, unique: true, maxlength: 80 },
  code: { type: String, default: '', trim: true, maxlength: 12 },
}));

const Enseignant = model('Enseignant', new Schema({
  nom: { type: String, required: true, trim: true, maxlength: 80 },
  prenom: { type: String, default: '', trim: true, maxlength: 80 },
  sexe: { type: String, enum: ['M', 'F', ''], default: '' },
  telephone: { type: String, default: '', maxlength: 40 },
  email: { type: String, default: '', maxlength: 120 },
  specialite: { type: String, default: '', maxlength: 80 },
  actif: { type: Boolean, default: true },
}, { timestamps: true }));

const Affectation = model('Affectation', new Schema({
  anneeId: { type: Id, required: true, index: true },
  classeId: { type: Id, required: true, index: true },
  matiereId: { type: Id, required: true },
  enseignantId: { type: Id, default: null },
  coefficient: { type: Number, default: 1, min: 0 },
  heuresSemaine: { type: Number, default: 0, min: 0 },
}));

const Eleve = model('Eleve', new Schema({
  matricule: { type: String, required: true, unique: true },
  nom: { type: String, required: true, trim: true, maxlength: 80 },
  prenom: { type: String, required: true, trim: true, maxlength: 80 },
  sexe: { type: String, enum: ['M', 'F'], required: true },
  dateNaissance: { type: Date, default: null },
  lieuNaissance: { type: String, default: '', maxlength: 80 },
  adresse: { type: String, default: '', maxlength: 200 },
  tuteurNom: { type: String, default: '', maxlength: 100 },
  tuteurTelephone: { type: String, default: '', maxlength: 40 },
  tuteurLien: { type: String, default: '', maxlength: 40 },
  statut: { type: String, enum: ['actif', 'sorti'], default: 'actif' },
  remarques: { type: String, default: '', maxlength: 500 },
}, { timestamps: true }));

const Inscription = model('Inscription', new Schema({
  eleveId: { type: Id, required: true, index: true },
  anneeId: { type: Id, required: true, index: true },
  classeId: { type: Id, required: true, index: true },
  date: { type: Date, default: Date.now },
  remise: { type: Number, default: 0, min: 0 },
  redoublant: { type: Boolean, default: false },
}));

const Presence = model('Presence', new Schema({
  anneeId: { type: Id, required: true },
  classeId: { type: Id, required: true },
  date: { type: String, required: true }, // AAAA-MM-JJ
  entrees: { type: [{ _id: false, eleveId: Id, statut: { type: String, enum: STATUTS_PRESENCE }, motif: { type: String, maxlength: 200 } }], default: [] },
  saisiPar: String,
}, { timestamps: true }));
Presence.schema.index({ classeId: 1, date: 1 });

const Evaluation = model('Evaluation', new Schema({
  anneeId: { type: Id, required: true, index: true },
  classeId: { type: Id, required: true, index: true },
  matiereId: { type: Id, required: true },
  periode: { type: Number, required: true, min: 0 },
  titre: { type: String, required: true, trim: true, maxlength: 80 },
  type: { type: String, enum: TYPES_EVAL, default: 'devoir' },
  date: { type: Date, default: Date.now },
  bareme: { type: Number, default: 20, min: 1 },
  poids: { type: Number, default: 1, min: 0 },
  notes: { type: [{ _id: false, eleveId: Id, valeur: { type: Number, default: null }, absent: { type: Boolean, default: false } }], default: [] },
  saisiPar: String,
}, { timestamps: true }));

const Observation = model('Observation', new Schema({
  anneeId: { type: Id, required: true }, eleveId: { type: Id, required: true },
  periode: { type: Number, required: true }, // -1 = année entière
  texte: { type: String, default: '', maxlength: 300 }, conduite: { type: String, default: '', maxlength: 40 },
}));
Observation.schema.index({ eleveId: 1, anneeId: 1, periode: 1 });

const Paiement = model('Paiement', new Schema({
  numero: { type: String, required: true, unique: true },
  inscriptionId: { type: Id, required: true, index: true },
  eleveId: { type: Id, required: true, index: true },
  anneeId: { type: Id, required: true, index: true },
  eleveNom: String, classeNom: String,
  libelle: { type: String, default: 'Scolarité', maxlength: 60 },
  montant: { type: Number, required: true, min: 1 },
  mode: { type: String, enum: MODES, default: 'especes' },
  date: { type: Date, default: Date.now },
  note: { type: String, default: '', maxlength: 200 },
  utilisateur: String,
  statut: { type: String, enum: ['valide', 'annule'], default: 'valide' },
  annulePar: String, motifAnnulation: String, dateAnnulation: Date,
}, { timestamps: true }));

const Depense = model('Depense', new Schema({
  date: { type: Date, default: Date.now, index: true },
  categorie: { type: String, default: 'Autre', maxlength: 60 },
  libelle: { type: String, required: true, maxlength: 150 },
  montant: { type: Number, required: true, min: 1 },
  utilisateur: String,
}));

const Creneau = model('Creneau', new Schema({
  anneeId: { type: Id, required: true, index: true },
  classeId: { type: Id, required: true, index: true },
  matiereId: { type: Id, required: true },
  enseignantId: { type: Id, default: null },
  jour: { type: Number, required: true, min: 1, max: 6 }, // 1 = lundi … 6 = samedi
  debut: { type: String, required: true }, fin: { type: String, required: true },
  salle: { type: String, default: '', maxlength: 30 },
}));

const Annonce = model('Annonce', new Schema({
  titre: { type: String, required: true, maxlength: 120 },
  texte: { type: String, default: '', maxlength: 2000 },
  cible: { type: String, enum: ['tous', 'enseignants', 'administration'], default: 'tous' },
  epingle: { type: Boolean, default: false },
  auteur: String, date: { type: Date, default: Date.now, index: true },
}));

const User = model('User', new Schema({
  nom: { type: String, required: true, trim: true },
  identifiant: { type: String, required: true, trim: true, lowercase: true, unique: true },
  role: { type: String, enum: ROLES, required: true },
  sel: { type: String, required: true }, hash: { type: String, required: true },
  enseignantId: { type: Id, default: null },
  actif: { type: Boolean, default: true }, derniereConnexion: Date,
}, { timestamps: true }));

const Session = model('Session', new Schema({
  tokenHash: { type: String, required: true, unique: true },
  userId: { type: Id, required: true },
  expireAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
}));

const Journal = model('Journal', new Schema({ date: { type: Date, default: Date.now, index: true }, utilisateur: String, action: String, details: String }));

async function getSettings() { return (await Settings.findOne().lean()) || (await Settings.create({})).toObject(); }
async function journaliser(utilisateur, action, details = '') {
  try { await Journal.create({ utilisateur: utilisateur || '—', action, details }); } catch (e) { console.error('Journal :', e.message); }
}
async function prochainNumero(prefixe, largeur = 6) {
  const c = await Counter.findOneAndUpdate({ _id: prefixe }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return `${prefixe}-${String(c.seq).padStart(largeur, '0')}`;
}

module.exports = {
  ROLES, MODES, STATUTS_PRESENCE, TYPES_EVAL, Settings, Counter, Annee, Classe, Matiere, Enseignant, Affectation, Eleve, Inscription,
  Presence, Evaluation, Observation, Paiement, Depense, Creneau, Annonce, User, Session, Journal, getSettings, journaliser, prochainNumero,
};
