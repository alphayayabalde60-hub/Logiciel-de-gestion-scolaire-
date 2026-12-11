// server.js — API REST + serveur de l'interface du logiciel de gestion scolaire
const express = require('express');
const mongoose = require('mongoose');
const path = require('path');
const os = require('os');
const config = require('./config');
const auth = require('./auth');
const backup = require('./backup');
const M = require('./models');
const { R, exiger } = require('./outils');

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'",
  });
  next();
});
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));
// Refuse les requêtes d'écriture venant d'un autre site
app.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.headers.origin) {
    try { if (new URL(req.headers.origin).host !== req.headers.host) return res.status(403).json({ erreur: 'Origine refusée.' }); }
    catch (e) { return res.status(403).json({ erreur: 'Origine refusée.' }); }
  }
  next();
});

app.use('/api', auth.charger);
app.use('/api/auth', auth.router);
app.use('/api', exiger(R.tous));

require('./routes-structure')(app);
require('./routes-eleves')(app);
require('./routes-notes')(app);
require('./routes-finance')(app);
require('./routes-admin')(app);

// ----------------------------------------------------------------- Erreurs
app.use('/api', (req, res) => res.status(404).json({ erreur: 'Route inconnue.' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') err.status = 413;
  if (err.name === 'ValidationError' || err.name === 'CastError') err.status = 400;
  if (err.code === 11000) { err.status = 409; err.message = 'Cet enregistrement existe déjà.'; }
  if (!err.status || err.status >= 500) console.error(err);
  res.status(err.status || 500).json({ erreur: err.status && err.status < 500 ? err.message : 'Erreur interne du serveur.' });
});

// ----------------------------------------------------------------- Démarrage
function adressesReseau(port) {
  const out = [];
  for (const liste of Object.values(os.networkInterfaces())) for (const i of liste || []) if (i.family === 'IPv4' && !i.internal) out.push(`http://${i.address}:${port}`);
  return out;
}

async function demarrer() {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  console.log('MongoDB connecté :', config.mongoUri);
  const modeles = ['User', 'Session', 'Eleve', 'Paiement', 'Annee', 'Matiere', 'Presence'];
  await Promise.all(modeles.map((n) => M[n].init().catch((e) => console.warn(`Index ${n} ignoré :`, e.message))));
  await M.getSettings();
  setInterval(() => M.Session.deleteMany({ expireAt: { $lt: new Date() } }).catch(() => {}), 3600 * 1000).unref();
  await backup.demarrerAuto();
  const serveur = app.listen(config.port, '0.0.0.0');
  await new Promise((resolve, reject) => { serveur.once('listening', resolve); serveur.once('error', reject); }).catch((e) => {
    console.error(e.code === 'EADDRINUSE' ? `Le port ${config.port} est déjà utilisé : le logiciel tourne peut-être déjà dans une autre fenêtre.` : e.message);
    process.exit(1);
  });
  const port = serveur.address().port;
  console.log(`Gestion scolaire prête : http://localhost:${port}`);
  const reseau = adressesReseau(port);
  if (reseau.length) console.log('Depuis un autre appareil du réseau :', reseau.join('  ou  '));
  console.log('Sauvegardes :', config.dossierSauvegardeAbs);
  return serveur;
}

if (require.main === module) {
  demarrer().catch((e) => { console.error("Impossible de démarrer. Vérifie que MongoDB est lancé.\n", e.message); process.exit(1); });
}
module.exports = { app, demarrer };
