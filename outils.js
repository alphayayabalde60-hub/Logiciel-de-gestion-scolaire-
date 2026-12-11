// outils.js — utilitaires communs aux routes
const mongoose = require('mongoose');
const auth = require('./auth');
const M = require('./models');

const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const erreur = (msg, status = 400) => Object.assign(new Error(msg), { status });
const nomUser = (req) => (req.user ? req.user.nom : '—');

function idValide(v, nom = 'identifiant') {
  const s = typeof v === 'string' ? v : '';
  if (!mongoose.isValidObjectId(s)) throw erreur(`${nom} invalide.`);
  return s;
}
const idOuNull = (v, nom) => (v === '' || v === null || v === undefined ? null : idValide(String(v), nom));
const texte = (v, max = 150) => String(v ?? '').trim().slice(0, max);
const nombre = (v) => { if (v === '' || v === null || v === undefined) return NaN; return Number(String(v).replace(/\s/g, '').replace(',', '.')); };
function montant(v, nom = 'Montant', defaut) {
  if ((v === '' || v === undefined || v === null) && defaut !== undefined) return defaut;
  const n = nombre(v);
  if (!Number.isFinite(n) || n < 0 || n > 1e10) throw erreur(`${nom} invalide.`);
  return Math.round(n);
}
const echapper = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fmtJour = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const estJour = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(new Date(`${s}T00:00:00`).getTime());
function dateOuNull(v, nom = 'Date') {
  if (v === '' || v === null || v === undefined) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw erreur(`${nom} invalide.`);
  return d;
}
function periode(q) {
  const du = estJour(q.du) ? q.du : fmtJour(new Date());
  const au = estJour(q.au) ? q.au : du;
  const debut = new Date(`${du}T00:00:00`), fin = new Date(`${au}T23:59:59.999`);
  if (fin < debut) throw erreur('Période invalide.');
  return { du, au, debut, fin };
}

// Droits (groupes de rôles)
const R = {
  tous: [],
  admin: ['admin'],
  structure: ['admin', 'direction'],                         // classes, matières, enseignants, emploi du temps, années
  eleves: ['admin', 'direction', 'secretariat'],             // créer / modifier les élèves et inscriptions
  lireFinance: ['admin', 'direction', 'comptable'],          // voir paiements, impayés, rapports
  ecrireFinance: ['admin', 'comptable'],                     // enregistrer un paiement ou une dépense
  annulerFinance: ['admin', 'direction'],
  appel: ['admin', 'direction', 'secretariat', 'enseignant'],
  annonces: ['admin', 'direction', 'secretariat'],
  bulletins: ['admin', 'direction', 'secretariat', 'enseignant'],
};
const exiger = (groupe) => auth.exiger(...groupe);
const a = (req, groupe) => groupe.includes(req.user.role);

// Année scolaire demandée (?anneeId=) ou année active
async function anneeCourante(req) {
  const q = req.query && req.query.anneeId;
  if (q) { const an = await M.Annee.findById(idValide(String(q), 'Année')).lean(); if (!an) throw erreur('Année introuvable.', 404); return an; }
  const s = await M.getSettings();
  const an = s.anneeId ? await M.Annee.findById(s.anneeId).lean() : null;
  if (!an) throw erreur("Aucune année scolaire active. Crée-en une dans « Années scolaires ».", 409);
  return an;
}
// Pour un enseignant : classes de l'année où il enseigne ou dont il est titulaire (null = toutes)
async function classesAutorisees(req, anneeId) {
  if (req.user.role !== 'enseignant') return null;
  const ens = req.user.enseignantId;
  if (!ens) return new Set();
  const [aff, tit] = await Promise.all([
    M.Affectation.find({ anneeId, enseignantId: ens }).select('classeId').lean(),
    M.Classe.find({ anneeId, titulaireId: ens }).select('_id').lean(),
  ]);
  return new Set([...aff.map((x) => String(x.classeId)), ...tit.map((x) => String(x._id))]);
}
async function verifierClasse(req, classeId, anneeId) {
  const c = await M.Classe.findById(idValide(String(classeId || ''), 'Classe')).lean();
  if (!c) throw erreur('Classe introuvable.', 404);
  const ok = await classesAutorisees(req, c.anneeId);
  if (ok && !ok.has(String(c._id))) throw erreur("Cette classe ne fait pas partie de tes classes.", 403);
  return c;
}
const nomComplet = (e) => `${e.nom} ${e.prenom}`.trim();
const mapPar = (liste, cle = '_id') => new Map(liste.map((x) => [String(x[cle]), x]));

// Export CSV (séparateur ; BOM UTF-8 pour Excel, protection contre l'injection de formules)
function csvCellule(v) {
  let s = v === null || v === undefined ? '' : v instanceof Date ? fmtJour(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function envoyerCsv(res, nom, entetes, lignes) {
  const corps = '﻿' + [entetes, ...lignes].map((l) => l.map(csvCellule).join(';')).join('\r\n');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${nom}"` }).send(corps);
}

module.exports = {
  ah, erreur, nomUser, idValide, idOuNull, texte, nombre, montant, echapper, fmtJour, estJour, dateOuNull, periode,
  R, exiger, a, anneeCourante, classesAutorisees, verifierClasse, nomComplet, mapPar, envoyerCsv,
};
