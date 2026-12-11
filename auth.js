// auth.js — comptes, mots de passe (scrypt), sessions par cookie, rôles
const crypto = require('crypto');
const express = require('express');
const config = require('./config');
const { User, Session, ROLES, journaliser } = require('./models');

const COOKIE = 'sid';
const MDP_MIN = 6;

// ---------------------------------------------------------------- Mots de passe
function hacher(motDePasse, sel = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(motDePasse), sel, 64).toString('hex');
  return { sel, hash };
}

function verifier(motDePasse, sel, hash) {
  const calc = crypto.scryptSync(String(motDePasse), sel, 64);
  const attendu = Buffer.from(hash, 'hex');
  return calc.length === attendu.length && crypto.timingSafeEqual(calc, attendu);
}

function controlerMotDePasse(mdp) {
  if (typeof mdp !== 'string' || mdp.length < MDP_MIN) {
    const e = new Error(`Le mot de passe doit contenir au moins ${MDP_MIN} caractères.`);
    e.status = 400;
    throw e;
  }
}

// ---------------------------------------------------------------- Sessions
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

function lireCookie(req, nom) {
  const brut = req.headers.cookie || '';
  for (const part of brut.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === nom) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

async function ouvrirSession(res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  const dureeMs = config.dureeSessionHeures * 3600 * 1000;
  await Session.create({ tokenHash: sha(token), userId: user._id, expireAt: new Date(Date.now() + dureeMs) });
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(dureeMs / 1000)}`);
}

async function fermerSession(req, res) {
  const token = lireCookie(req, COOKIE);
  if (token) await Session.deleteOne({ tokenHash: sha(token) });
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

// Charge req.user si la session est valide (ne bloque rien)
async function charger(req, res, next) {
  try {
    const token = lireCookie(req, COOKIE);
    if (token) {
      const s = await Session.findOne({ tokenHash: sha(token), expireAt: { $gt: new Date() } }).lean();
      if (s) {
        const u = await User.findById(s.userId).lean();
        if (u && u.actif) req.user = { id: String(u._id), nom: u.nom, identifiant: u.identifiant, role: u.role, enseignantId: u.enseignantId ? String(u.enseignantId) : null };
      }
    }
    next();
  } catch (e) {
    next(e);
  }
}

// Exige une connexion, et un des rôles listés (tous si aucun)
const exiger = (...roles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ erreur: 'Connexion requise.' });
  if (roles.length && !roles.includes(req.user.role)) {
    return res.status(403).json({ erreur: "Tu n'as pas le droit de faire cette action." });
  }
  next();
};

// ---------------------------------------------------------------- Anti force brute
const echecs = new Map(); // clé -> { n, jusqua }
const MAX_ECHECS = 5;
const BLOCAGE_MS = 5 * 60 * 1000;

function bloque(cle) {
  const e = echecs.get(cle);
  return e && e.jusqua > Date.now();
}
function noterEchec(cle) {
  const e = echecs.get(cle) || { n: 0, jusqua: 0 };
  e.n += 1;
  if (e.n >= MAX_ECHECS) {
    e.jusqua = Date.now() + BLOCAGE_MS;
    e.n = 0;
  }
  echecs.set(cle, e);
}

// ---------------------------------------------------------------- Routes /api/auth
const router = express.Router();
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.get(
  '/etat',
  ah(async (req, res) => {
    res.json({ initialise: (await User.countDocuments()) > 0, utilisateur: req.user || null });
  })
);

// Création du premier compte administrateur (une seule fois)
router.post(
  '/setup',
  ah(async (req, res) => {
    if ((await User.countDocuments()) > 0) return res.status(403).json({ erreur: 'Le logiciel est déjà configuré.' });
    const { nom, identifiant, motDePasse } = req.body || {};
    if (!nom || !identifiant) return res.status(400).json({ erreur: "Le nom et l'identifiant sont obligatoires." });
    controlerMotDePasse(motDePasse);
    const { sel, hash } = hacher(motDePasse);
    const u = await User.create({ nom, identifiant, role: 'admin', sel, hash });
    await ouvrirSession(res, u);
    await journaliser(u.nom, 'Création du compte administrateur', u.identifiant);
    res.status(201).json({ ok: true });
  })
);

router.post(
  '/login',
  ah(async (req, res) => {
    const identifiant = String((req.body || {}).identifiant || '').trim().toLowerCase();
    const motDePasse = String((req.body || {}).motDePasse || '');
    const cle = `${req.ip}|${identifiant}`;
    if (bloque(cle)) {
      return res.status(429).json({ erreur: 'Trop de tentatives. Réessaie dans quelques minutes.' });
    }
    const u = await User.findOne({ identifiant });
    if (!u || !u.actif || !verifier(motDePasse, u.sel, u.hash)) {
      noterEchec(cle);
      await journaliser(identifiant || '—', 'Échec de connexion');
      return res.status(401).json({ erreur: 'Identifiant ou mot de passe incorrect.' });
    }
    echecs.delete(cle);
    await User.updateOne({ _id: u._id }, { $set: { derniereConnexion: new Date() } });
    await ouvrirSession(res, u);
    await journaliser(u.nom, 'Connexion');
    res.json({ ok: true, utilisateur: { id: String(u._id), nom: u.nom, identifiant: u.identifiant, role: u.role, enseignantId: u.enseignantId ? String(u.enseignantId) : null } });
  })
);

router.post(
  '/logout',
  ah(async (req, res) => {
    await fermerSession(req, res);
    res.json({ ok: true });
  })
);

router.post(
  '/mot-de-passe',
  exiger(),
  ah(async (req, res) => {
    const { ancien, nouveau } = req.body || {};
    const u = await User.findById(req.user.id);
    if (!u || !verifier(String(ancien || ''), u.sel, u.hash)) {
      return res.status(400).json({ erreur: 'Ancien mot de passe incorrect.' });
    }
    controlerMotDePasse(nouveau);
    Object.assign(u, hacher(nouveau));
    await u.save();
    await journaliser(u.nom, 'Changement de son mot de passe');
    res.json({ ok: true });
  })
);

module.exports = {
  router, charger, exiger, hacher, verifier, controlerMotDePasse, ROLES, MDP_MIN, fermerSession,
};
