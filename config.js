// config.js — charge config.json (modifiable par l'école) ; les variables d'environnement l'emportent.
const fs = require('fs');
const path = require('path');

const defauts = {
  port: 5001,
  mongoUri: 'mongodb://127.0.0.1:27017/ecole_db',
  dossierSauvegarde: 'sauvegardes',
  dossierCopieSauvegarde: '',
  sauvegardesConservees: 40,
  dureeSessionHeures: 12,
};

let fichier = {};
try {
  fichier = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
} catch (e) {
  if (e.code !== 'ENOENT') console.error('config.json illisible, valeurs par défaut utilisées :', e.message);
}

const c = { ...defauts, ...fichier };
if (process.env.PORT) c.port = Number(process.env.PORT);
if (process.env.MONGO_URI) c.mongoUri = process.env.MONGO_URI;
if (process.env.BACKUP_DIR) c.dossierSauvegarde = process.env.BACKUP_DIR;
if (process.env.BACKUP_COPY_DIR) c.dossierCopieSauvegarde = process.env.BACKUP_COPY_DIR;

c.dossierSauvegardeAbs = path.resolve(__dirname, c.dossierSauvegarde);
c.dossierCopieAbs = c.dossierCopieSauvegarde ? path.resolve(__dirname, c.dossierCopieSauvegarde) : '';

module.exports = c;
