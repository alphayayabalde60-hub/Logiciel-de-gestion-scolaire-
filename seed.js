// Données de démonstration. Ne fonctionne QUE sur une base vide (rien n'est effacé).
// Usage :  npm run seed -- --oui      (comptes : admin / admin123, direction / direction123, secretariat / secretariat123, comptable / comptable123, prof / prof123)
if (!process.argv.includes('--oui')) {
  console.log('Ceci remplit la base avec des données de DÉMONSTRATION (base vide uniquement).\nPour continuer : npm run seed -- --oui');
  process.exit(0);
}
process.env.PORT = process.env.PORT || '0'; // port libre : ne gêne pas le logiciel s'il tourne déjà
const { demarrer } = require('./server');
const mongoose = require('mongoose');

// Petit générateur pseudo-aléatoire (mêmes données à chaque fois)
let graine = 12345;
const alea = () => { graine = (graine * 1103515245 + 12345) & 0x7fffffff; return graine / 0x7fffffff; };
const choisir = (l) => l[Math.floor(alea() * l.length)];
const jourStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

(async () => {
  const srv = await demarrer();
  const port = srv.address().port, base = `http://127.0.0.1:${port}/api`;
  let cookie = '';
  const api = async (url, body, method) => {
    const r = await fetch(base + url, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: `http://127.0.0.1:${port}` }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${url} : ${d.erreur || r.status}`);
    return d;
  };
  try {
    const etat = await api('/auth/etat');
    if (etat.initialise) throw new Error("La base contient déjà des données : la démonstration ne s'applique qu'à une base vide.");
    await api('/auth/setup', { nom: 'Administrateur', identifiant: 'admin', motDePasse: 'admin123', confirmation: 'admin123' });
    await api('/auth/login', { identifiant: 'admin', motDePasse: 'admin123' });
    const s = await api('/settings');
    await api('/settings', { ...s, ecole: 'Complexe scolaire Les Étoiles', adresse: 'Quartier Hamdallaye, Bamako', telephone: '20 00 00 00', email: 'contact@etoiles.example', directeur: 'Mme Kadiatou Sidibé', messageRecu: 'Merci. Conservez ce reçu.' }, 'PUT');

    const auj = new Date(), a0 = auj.getMonth() >= 8 ? auj.getFullYear() : auj.getFullYear() - 1;
    const debutAnnee = new Date(a0, 9, 1);
    const an = await api('/annees', { libelle: `${a0}-${a0 + 1}`, debut: jourStr(debutAnnee), fin: jourStr(new Date(a0 + 1, 5, 30)) });

    const mats = {};
    for (const [nom, code] of [['Mathématiques', 'MATH'], ['Français', 'FR'], ['Anglais', 'ANG'], ['Histoire-Géographie', 'HG'], ['Sciences physiques', 'SP'], ['SVT', 'SVT'], ['Éducation civique', 'EC'], ['EPS', 'EPS']]) mats[code] = await api('/matieres', { nom, code });
    const ens = {};
    for (const [cle, nom, prenom, sexe, spe] of [['m', 'Traoré', 'Seydou', 'M', 'Mathématiques'], ['f', 'Coulibaly', 'Aïssata', 'F', 'Français'], ['a', 'Keita', 'Moussa', 'M', 'Anglais'], ['h', 'Sangaré', 'Fanta', 'F', 'Histoire-Géographie'], ['s', 'Diarra', 'Boubacar', 'M', 'Sciences']]) ens[cle] = await api('/enseignants', { nom, prenom, sexe, specialite: spe, telephone: '7' + Math.floor(1000000 + alea() * 8999999) });

    const defs = [['6e A', '6e', 'f', 180000], ['5e A', '5e', 'm', 195000], ['4e A', '4e', 'h', 210000]];
    const classes = [];
    for (const [nom, niveau, tit, montant] of defs) classes.push(await api('/classes', { nom, niveau, capacite: 40, titulaireId: ens[tit]._id, frais: [{ libelle: 'Inscription', montant: 15000 }, { libelle: 'Scolarité', montant }, { libelle: 'Tenue', montant: 12000 }] }));
    const aff = [['MATH', 'm', 4, 5], ['FR', 'f', 4, 5], ['ANG', 'a', 2, 3], ['HG', 'h', 2, 3], ['SP', 's', 2, 3], ['SVT', 's', 2, 2], ['EC', 'h', 1, 1], ['EPS', 'a', 1, 2]];
    for (const c of classes) for (const [code, e, coef, h] of aff) await api('/affectations', { classeId: c._id, matiereId: mats[code]._id, enseignantId: ens[e]._id, coefficient: coef, heuresSemaine: h }, 'PUT');
    // Emploi du temps (créneaux décalés pour éviter les conflits)
    const horaires = [['08:00', '10:00'], ['10:15', '12:15'], ['14:00', '16:00']];
    const prog = [['MATH', 1, 0], ['FR', 1, 1], ['ANG', 2, 0], ['HG', 2, 1], ['SP', 3, 0], ['SVT', 3, 1], ['FR', 4, 0], ['MATH', 4, 1], ['EC', 5, 0], ['EPS', 5, 2]];
    for (const [ci, c] of classes.entries()) for (const [code, jour, h] of prog) {
      const dec = (h + ci) % 3; // une classe par créneau pour un même enseignant
      try { await api('/creneaux', { classeId: c._id, matiereId: mats[code]._id, jour, debut: horaires[dec][0], fin: horaires[dec][1], salle: `Salle ${ci + 1}` }); } catch (e) { /* conflit : on ignore ce cours de démonstration */ }
    }

    // Élèves
    const noms = ['Diallo', 'Traoré', 'Coulibaly', 'Keita', 'Sangaré', 'Diarra', 'Konaté', 'Sidibé', 'Touré', 'Camara', 'Doumbia', 'Dembélé', 'Cissé', 'Bagayoko', 'Sow', 'Baldé', 'Maïga', 'Ouattara'];
    const filles = ['Aminata', 'Fatoumata', 'Mariam', 'Kadidia', 'Awa', 'Rokia', 'Nana', 'Oumou', 'Salimata', 'Hawa', 'Assa', 'Djénéba'];
    const garcons = ['Mamadou', 'Ibrahim', 'Oumar', 'Sekou', 'Adama', 'Moussa', 'Bakary', 'Souleymane', 'Lassine', 'Yacouba', 'Cheick', 'Amadou'];
    const insc = [];
    let n = 0;
    for (const [ci, c] of classes.entries()) for (let i = 0; i < 10; i++) {
      const f = alea() < 0.5, nom = noms[(n * 7 + i * 3 + ci) % noms.length], prenom = f ? filles[(n + i) % filles.length] : garcons[(n + i) % garcons.length];
      const e = await api('/eleves', { nom, prenom, sexe: f ? 'F' : 'M', dateNaissance: `${2013 - ci}-${String(1 + (n % 12)).padStart(2, '0')}-${String(1 + (n % 27)).padStart(2, '0')}`, lieuNaissance: 'Bamako', tuteurNom: `${choisir(['M.', 'Mme'])} ${nom}`, tuteurTelephone: '6' + Math.floor(1000000 + alea() * 8999999), tuteurLien: choisir(['Père', 'Mère', 'Oncle']), classeId: c._id, remise: i === 3 ? 20000 : 0 }).catch(() => null);
      n++; if (e) insc.push({ e, c });
    }

    // Notes : 2 évaluations par matière pour les périodes 1 et 2 (T3 laissé vide)
    for (const c of classes) {
      const grille0 = await api(`/evaluations/grille?classeId=${c._id}&matiereId=${mats.MATH._id}&periode=0`);
      const ids = grille0.eleves.map((x) => x.eleveId);
      const niveauEleve = Object.fromEntries(ids.map((id) => [id, 6 + alea() * 9]));
      for (const code of Object.keys(mats)) for (const p of [0, 1]) for (const [titre, type, poids] of [['Devoir 1', 'devoir', 1], ['Composition', 'composition', 2]]) {
        const d = new Date(debutAnnee); d.setMonth(d.getMonth() + p * 3 + 1); d.setDate(10 + poids);
        const ev = await api('/evaluations', { classeId: c._id, matiereId: mats[code]._id, periode: p, titre, type, date: jourStr(d), bareme: 20, poids });
        const notes = ids.map((id) => ({ eleveId: id, absent: alea() < 0.03, valeur: Math.max(0, Math.min(20, Math.round((niveauEleve[id] + (alea() - 0.5) * 6) * 2) / 2)) }));
        await api(`/evaluations/${ev._id}`, { notes }, 'PUT');
      }
    }
    // Observations du titulaire (1er trimestre)
    for (const { e } of insc.slice(0, 6)) await api('/bulletins/observation', { eleveId: e._id, periode: 0, texte: choisir(['Bon travail, continue ainsi.', 'Peut mieux faire : plus de régularité.', 'Élève sérieux et appliqué.', 'Des efforts à poursuivre en calcul.']), conduite: choisir(['Bonne', 'Très bonne', 'Assez bonne']) }, 'PUT');

    // Présences : 12 jours de classe récents
    let nbAppels = 0;
    for (let k = 1; k <= 20 && nbAppels < 12; k++) {
      const d = new Date(); d.setDate(d.getDate() - k);
      if (d.getDay() === 0 || d.getDay() === 6 || d < debutAnnee) continue;
      nbAppels++;
      for (const c of classes) {
        const entrees = insc.filter((x) => x.c._id === c._id).map(({ e }) => { const r = alea(); return { eleveId: e._id, statut: r < 0.07 ? 'absent' : r < 0.1 ? 'retard' : r < 0.12 ? 'excuse' : 'present', motif: r < 0.12 && r >= 0.1 ? 'Maladie' : '' }; });
        await api('/presences/appel', { classeId: c._id, date: jourStr(d), entrees }, 'PUT');
      }
    }

    // Paiements : quelques élèves soldés, d'autres partiels, d'autres rien
    const modes = ['especes', 'mobile', 'virement', 'cheque'];
    const sit = await api('/scolarite/situation');
    for (const [i, l] of sit.lignes.entries()) {
      const mode = modes[i % 4], t = i % 5;
      const d = new Date(debutAnnee); d.setDate(d.getDate() + 5 + (i % 40));
      const date = jourStr(d > auj ? auj : d);
      if (t === 0) await api('/paiements', { inscriptionId: l.inscriptionId, montant: l.reste, libelle: 'Scolarité', mode, date });
      else if (t === 1 || t === 2) { await api('/paiements', { inscriptionId: l.inscriptionId, montant: 15000, libelle: 'Inscription', mode, date }); await api('/paiements', { inscriptionId: l.inscriptionId, montant: 60000 + t * 20000, libelle: 'Scolarité', mode: 'mobile', date: jourStr(auj) }); }
      else if (t === 3) await api('/paiements', { inscriptionId: l.inscriptionId, montant: 15000, libelle: 'Inscription', mode, date });
    }
    for (const [cat, lib, m] of [['Salaires', 'Salaires du mois', 650000], ['Fournitures', 'Craies, cahiers de présence', 45000], ['Électricité / eau', 'Facture EDM', 38000], ['Entretien', 'Réparation des bancs', 25000]]) await api('/depenses', { categorie: cat, libelle: lib, montant: m, date: jourStr(auj) });

    await api('/annonces', { titre: 'Rentrée scolaire', texte: 'Les cours ont commencé. Merci de respecter les horaires : 8h00 le matin.', cible: 'tous', epingle: true });
    await api('/annonces', { titre: 'Réunion des enseignants', texte: 'Vendredi à 15h, en salle des professeurs : préparation des compositions.', cible: 'enseignants' });
    await api('/annonces', { titre: 'Rappel scolarité', texte: 'Relancer les parents dont le reste à payer dépasse 100 000.', cible: 'administration' });

    for (const [nom, identifiant, role, mdp, extra] of [['Mme Sidibé (Direction)', 'direction', 'direction', 'direction123', {}], ['Secrétariat', 'secretariat', 'secretariat', 'secretariat123', {}], ['Comptable', 'comptable', 'comptable', 'comptable123', {}], ['M. Traoré (prof de maths)', 'prof', 'enseignant', 'prof123', { enseignantId: ens.m._id }]]) await api('/utilisateurs', { nom, identifiant, role, motDePasse: mdp, ...extra });

    console.log(`\nDonnées de démonstration créées : ${insc.length} élèves, ${classes.length} classes.\n`);
    console.log('Comptes :\n  admin / admin123        (tout)\n  direction / direction123\n  secretariat / secretariat123\n  comptable / comptable123\n  prof / prof123          (enseignant de maths)\n');
  } catch (e) { console.error('\nÉchec :', e.message); process.exitCode = 1; }
  srv.close(); await mongoose.disconnect(); process.exit(process.exitCode || 0);
})();
