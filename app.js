// app.js — outils communs, connexion, navigation, tableau de bord, annonces, mon compte
const vueEl = document.getElementById('vue');
const ROLES = { admin: 'Administrateur', direction: 'Direction', secretariat: 'Secrétariat', comptable: 'Comptable', enseignant: 'Enseignant' };
const MODES = { especes: 'Espèces', mobile: 'Mobile money', virement: 'Virement', cheque: 'Chèque' };
const JOURS = ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const STATUTS = { present: 'Présent', absent: 'Absent', retard: 'Retard', excuse: 'Excusé' };
// [clé, libellé, rôles autorisés : a=admin d=direction s=secrétariat c=comptable e=enseignant]
const MENU = [
  ['Accueil', [['tableau', 'Tableau de bord', 'adsce'], ['annonces', 'Annonces', 'adsce']]],
  ['Élèves', [['eleves', 'Élèves', 'adse'], ['presences', 'Appel / présences', 'adse']]],
  ['Pédagogie', [['notes', 'Notes', 'adse'], ['bulletins', 'Bulletins', 'adse'], ['emploi', 'Emploi du temps', 'adsce']]],
  ['École', [['classes', 'Classes', 'adsce'], ['enseignants', 'Enseignants', 'ads'], ['matieres', 'Matières', 'ad'], ['annees', 'Années scolaires', 'ad']]],
  ['Finances', [['scolarite', 'Scolarité', 'adc'], ['depenses', 'Dépenses', 'adc'], ['rapports', 'Rapports', 'adc']]],
  ['Administration', [['parametres', 'Paramètres', 'a'], ['comptes', 'Comptes', 'a'], ['sauvegardes', 'Sauvegardes', 'a'], ['journal', 'Journal', 'a']]],
];
const CODE = { admin: 'a', direction: 'd', secretariat: 's', comptable: 'c', enseignant: 'e' };

// ------------------------------------------------------------------ Outils
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let settings = {}, moi = null, anneeActive = null, vueCourante = 'tableau';
const role = (...l) => moi && l.includes(moi.role);
const structure = () => role('admin', 'direction');
const peutEleves = () => role('admin', 'direction', 'secretariat');
const argent = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/[  ]/g, ' ')} ${settings.devise || 'FCFA'}`;
const dateFr = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');
const dateHeure = (d) => new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const jour = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const jourISO = (d) => (d ? jour(new Date(d)) : '');
const note = (n) => (n === null || n === undefined ? '—' : Number(n).toFixed(2).replace('.', ','));
const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const lire = (form) => Object.fromEntries(new FormData(form));
const bar = (champs) => `<div class="barre-outils">${champs}</div>`;
const options = (liste, sel, vide) => (vide !== undefined ? `<option value="">${esc(vide)}</option>` : '') + liste.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`).join('');
const nomE = (e) => `${e.nom} ${e.prenom || ''}`.trim();
const age = (d) => { if (!d) return ''; const n = new Date(d), t = new Date(); let a = t.getFullYear() - n.getFullYear(); if (t < new Date(t.getFullYear(), n.getMonth(), n.getDate())) a--; return a; };

async function api(url, { method = 'GET', body } = {}) {
  const r = await fetch('/api' + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && !url.startsWith('/auth/')) { ecranConnexion('Ta session a expiré : reconnecte-toi.'); throw new Error('Session expirée.'); }
  if (!r.ok) throw new Error(data.erreur || 'Erreur du serveur');
  return data;
}
let timerToast;
function toast(msg, ok = true) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = ok ? 'ok' : 'ko';
  clearTimeout(timerToast); timerToast = setTimeout(() => (t.className = ''), 4200);
}
async function agir(fn) { try { await fn(); } catch (e) { if (e.message !== 'Session expirée.') toast(e.message, false); } }

// Fenêtre modale : renvoie { el, fermer }
function modal(titre, corps, { large = false, onFermer } = {}) {
  const racine = document.getElementById('modalRoot');
  const fond = document.createElement('div');
  fond.className = 'modal-fond';
  fond.innerHTML = `<div class="modal ${large ? 'large' : ''}" role="dialog" aria-modal="true"><div class="modal-tete"><h3>${titre}</h3><button class="x" aria-label="Fermer">✕</button></div><div class="modal-corps">${corps}</div></div>`;
  racine.append(fond);
  const fermer = () => { fond.remove(); if (onFermer) onFermer(); };
  fond.querySelector('.x').onclick = fermer;
  fond.addEventListener('mousedown', (e) => { if (e.target === fond) fermer(); });
  const echap = (e) => { if (e.key === 'Escape' && racine.lastElementChild === fond) { fermer(); document.removeEventListener('keydown', echap); } };
  document.addEventListener('keydown', echap);
  const premier = fond.querySelector('input:not([type=hidden]):not([type=file]),select,textarea'); if (premier) premier.focus();
  return { el: fond.querySelector('.modal-corps'), fermer };
}
const confirmer = (msg) => window.confirm(msg);
const carte = (titre, valeur, sous = '', classe = '') => `<div class="kpi ${classe}"><span>${esc(titre)}</span><b>${valeur}</b>${sous ? `<small>${sous}</small>` : ''}</div>`;
const pastille = (txt, couleur = 'gris') => `<span class="pastille ${couleur}">${esc(txt)}</span>`;

// Télécharge un CSV ou ouvre l'impression d'un bloc
function telecharger(nom, contenu, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + contenu], { type })); a.download = nom; a.click(); URL.revokeObjectURL(a.href);
}
function imprimer(titre) {
  const ancien = document.title; if (titre) document.title = titre;
  document.body.classList.add('impr');
  const fin = () => { document.body.classList.remove('impr'); document.title = ancien; window.removeEventListener('afterprint', fin); };
  window.addEventListener('afterprint', fin);
  window.print();
}

// Lecture de fichiers CSV (import)
function decoderTexte(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); } catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}
function parserCSV(texte) {
  const premiere = texte.split(/\r?\n/).find((l) => l.trim()) || '';
  const sep = [';', '\t', ','].map((s) => [s, premiere.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const lignes = []; let ligne = [], champ = '', guil = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guil) { if (c === '"' && texte[i + 1] === '"') { champ += '"'; i++; } else if (c === '"') guil = false; else champ += c; }
    else if (c === '"') guil = true;
    else if (c === sep) { ligne.push(champ); champ = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && texte[i + 1] === '\n') i++; ligne.push(champ); champ = ''; if (ligne.some((x) => x.trim())) lignes.push(ligne); ligne = []; }
    else champ += c;
  }
  ligne.push(champ); if (ligne.some((x) => x.trim())) lignes.push(ligne);
  return lignes.map((l) => l.map((x) => x.trim()));
}

// ------------------------------------------------------------------ Navigation
const vues = { tableau, annonces, compte };
function construireMenu() {
  const c = CODE[moi.role];
  document.getElementById('menu').innerHTML = MENU.map(([groupe, items]) => {
    const permis = items.filter((i) => i[2].includes(c));
    return permis.length ? `<div class="groupe">${groupe}</div>${permis.map(([k, l]) => `<button data-vue="${k}">${l}</button>`).join('')}` : '';
  }).join('');
}
function aller(nom) {
  vueCourante = nom;
  document.querySelectorAll('#menu button').forEach((b) => b.classList.toggle('actif', b.dataset.vue === nom));
  const lib = document.querySelector(`#menu button[data-vue="${nom}"]`);
  document.getElementById('titreMobile').textContent = lib ? lib.textContent : 'Mon compte';
  document.getElementById('lateral').classList.remove('ouvert');
  agir(() => vues[nom]());
}
document.getElementById('menu').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) aller(b.dataset.vue); });
document.getElementById('burger').onclick = () => document.getElementById('lateral').classList.toggle('ouvert');
document.getElementById('btnCompte').onclick = () => aller('compte');
document.getElementById('btnQuitter').onclick = () => agir(async () => { await api('/auth/logout', { method: 'POST' }); ecranConnexion(); });

// ------------------------------------------------------------------ Connexion / installation
function afficherEcran(html) {
  document.getElementById('app').hidden = true;
  const e = document.getElementById('ecran'); e.hidden = false; e.innerHTML = html;
  return e;
}
function ecranInstallation() {
  const e = afficherEcran(`<form class="connexion carte" id="f"><div class="logo-grand">🎓</div><h2>Bienvenue 👋</h2>
    <p>Première utilisation : crée le compte de l'<b>administrateur</b>. Note bien le mot de passe.</p>
    <label>Nom complet<input name="nom" required placeholder="ex : Alpha Baldé"></label>
    <label>Identifiant<input name="identifiant" required autocomplete="username" placeholder="ex : admin"></label>
    <label>Mot de passe (6 caractères minimum)<input type="password" name="motDePasse" required autocomplete="new-password"></label>
    <label>Confirmer le mot de passe<input type="password" name="confirmation" required autocomplete="new-password"></label>
    <button class="btn">Créer le compte et commencer</button></form>`);
  e.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); agir(async () => {
    const d = lire(ev.target);
    if (d.motDePasse !== d.confirmation) throw new Error('Les deux mots de passe ne sont pas identiques.');
    await api('/auth/setup', { method: 'POST', body: d });
    const r = await api('/auth/login', { method: 'POST', body: { identifiant: d.identifiant, motDePasse: d.motDePasse } });
    await entrer(r.utilisateur); }); };
}
function ecranConnexion(message) {
  moi = null;
  const e = afficherEcran(`<form class="connexion carte" id="f"><div class="logo-grand">🎓</div><h2>Connexion</h2>
    ${message ? `<p class="message erreur">${esc(message)}</p>` : ''}
    <label>Identifiant<input name="identifiant" required autocomplete="username" autofocus></label>
    <label>Mot de passe<input type="password" name="motDePasse" required autocomplete="current-password"></label>
    <button class="btn">Se connecter</button></form>`);
  e.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); agir(async () => {
    const r = await api('/auth/login', { method: 'POST', body: lire(ev.target) });
    await entrer(r.utilisateur); }); };
}
async function rafraichirContexte() {
  settings = await api('/settings');
  const annees = await api('/annees');
  anneeActive = annees.find((a) => a.active) || null;
  document.getElementById('nomEcole').textContent = settings.ecole;
  document.title = settings.ecole + ' — Gestion scolaire';
  document.getElementById('anneeActive').innerHTML = anneeActive ? `Année : <b>${esc(anneeActive.libelle)}</b>` : '<b>Aucune année active</b>';
}
async function entrer(utilisateur) {
  moi = utilisateur;
  await rafraichirContexte();
  document.getElementById('ecran').hidden = true;
  document.getElementById('app').hidden = false;
  document.getElementById('qui').innerHTML = `<b>${esc(moi.nom)}</b><br><span>${ROLES[moi.role]}</span>`;
  construireMenu();
  aller('tableau');
}
// Message affiché quand aucune année scolaire n'existe encore
function sansAnnee() {
  vueEl.innerHTML = `<h2>Commençons par l'année scolaire</h2><div class="carte"><p>Aucune année scolaire n'est active. ${structure() ? 'Crée-la dans <b>École → Années scolaires</b> (ex. 2025-2026), puis ajoute tes classes, matières et enseignants.' : 'Demande à la direction de la créer.'}</p>${structure() ? '<button class="btn" id="vers">Créer l\'année scolaire</button>' : ''}</div>`;
  const b = document.getElementById('vers'); if (b) b.onclick = () => aller('annees');
}

// ------------------------------------------------------------------ Tableau de bord
async function tableau() {
  const d = await api('/tableau-de-bord');
  if (!d.annee) return sansAnnee();
  const ann = d.annonces.length ? `<div class="carte"><h3>📢 Annonces</h3>${d.annonces.map((a) => `<div class="annonce ${a.epingle ? 'epingle' : ''}"><b>${a.epingle ? '📌 ' : ''}${esc(a.titre)}</b> <small>${dateFr(a.date)}</small><p>${esc(a.texte)}</p></div>`).join('')}</div>` : '';
  if (d.role === 'enseignant') {
    vueEl.innerHTML = `<h2>Bonjour ${esc(moi.nom)}</h2>
      ${!moi.enseignantId && !d.mesClasses.length ? '<p class="message erreur">Ton compte n\'est pas encore relié à une fiche enseignant : demande à l\'administrateur de le faire (Comptes → Modifier).</p>' : ''}
      <div class="deux"><div class="carte"><h3>Mes classes</h3>${d.mesClasses.length ? `<table>${d.mesClasses.map((c) => `<tr><td><b>${esc(c.nom)}</b></td><td class="d">${c.effectif} élève(s)</td></tr>`).join('')}</table>` : '<p class="vide">Aucune classe affectée.</p>'}</div>
      <div class="carte"><h3>Mes cours aujourd'hui</h3>${d.mesCreneaux.length ? `<table>${d.mesCreneaux.map((c) => `<tr><td>${c.debut}–${c.fin}</td><td><b>${esc(c.matiereNom)}</b> · ${esc(c.classeNom)}</td><td>${esc(c.salle)}</td></tr>`).join('')}</table>` : '<p class="vide">Pas de cours aujourd\'hui.</p>'}</div></div>${ann}`;
    return;
  }
  const f = d.finance;
  vueEl.innerHTML = `<h2>Tableau de bord <small class="soustitre">${esc(d.annee.libelle)}</small></h2>
    <div class="kpis">
      ${carte('Élèves inscrits', d.effectifs.total, `${d.effectifs.garcons} garçons · ${d.effectifs.filles} filles`)}
      ${carte('Classes', d.nbClasses)}${carte('Enseignants', d.nbEnseignants)}
      ${d.aujourdhui ? carte('Absents aujourd\'hui', d.aujourdhui.absents, `${d.aujourdhui.appelsFaits} appel(s) fait(s) · ${d.aujourdhui.retards} retard(s)`, d.aujourdhui.absents ? 'orange' : 'vert') : ''}
    </div>
    ${f ? `<div class="kpis">${carte('Scolarité attendue', argent(f.du))}${carte('Déjà encaissé', argent(f.paye), f.taux === null ? '' : `${f.taux} %`, 'vert')}${carte('Reste à recouvrer', argent(f.reste), `${f.nbImpayes} élève(s) en retard`, f.reste ? 'orange' : 'vert')}${carte('Encaissé ce mois', argent(f.recettesMois), `dépenses : ${argent(f.depensesMois)}`)}</div>` : ''}
    <div class="deux"><div class="carte"><h3>Effectifs par classe</h3>${d.effectifs.parClasse.length ? `<table>${d.effectifs.parClasse.map((c) => `<tr><td>${esc(c.classe)}</td><td class="d">${c.effectif}${c.capacite ? ' / ' + c.capacite : ''}</td></tr>`).join('')}</table>` : '<p class="vide">Aucune classe.</p>'}</div>${ann || '<div class="carte"><p class="vide">Aucune annonce.</p></div>'}</div>`;
}

// ------------------------------------------------------------------ Annonces
async function annonces() {
  const l = await api('/annonces');
  const g = role('admin', 'direction', 'secretariat');
  vueEl.innerHTML = `<h2>Annonces</h2>${g ? bar('<button class="btn" id="nouveau">+ Nouvelle annonce</button>') : ''}
    ${l.length ? l.map((a) => `<div class="carte annonce ${a.epingle ? 'epingle' : ''}"><div class="barre-outils"><b>${a.epingle ? '📌 ' : ''}${esc(a.titre)}</b>${pastille({ tous: 'Tout le monde', enseignants: 'Enseignants', administration: 'Administration' }[a.cible], 'bleu')}<span class="espace"></span><small>${esc(a.auteur)} · ${dateFr(a.date)}</small>${g ? `<button class="lien-bleu" data-e="${a._id}">Modifier</button><button class="lien" data-s="${a._id}">Supprimer</button>` : ''}</div><p>${esc(a.texte).replace(/\n/g, '<br>')}</p></div>`).join('') : '<p class="vide">Aucune annonce.</p>'}`;
  const form = (a) => {
    const m = modal(a ? 'Modifier l\'annonce' : 'Nouvelle annonce', `<form id="f"><div class="grille un"><label>Titre<input name="titre" required maxlength="120" value="${esc(a?.titre)}"></label>
      <label>Message<textarea name="texte" rows="5" maxlength="2000">${esc(a?.texte)}</textarea></label>
      <label>Destinataires<select name="cible">${options([['tous', 'Tout le monde'], ['enseignants', 'Enseignants'], ['administration', 'Administration (direction, secrétariat, comptabilité)']], a?.cible || 'tous')}</select></label>
      <label class="coche"><input type="checkbox" name="epingle" ${a?.epingle ? 'checked' : ''}> Épingler en haut</label></div><div class="actions"><button class="btn">Enregistrer</button></div></form>`);
    m.el.querySelector('#f').onsubmit = (e) => { e.preventDefault(); agir(async () => {
      const d = lire(e.target); d.epingle = new FormData(e.target).has('epingle');
      await api(a ? `/annonces/${a._id}` : '/annonces', { method: a ? 'PUT' : 'POST', body: d }); m.fermer(); annonces(); }); };
  };
  if (g) {
    document.getElementById('nouveau').onclick = () => form();
    vueEl.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => form(l.find((x) => x._id === b.dataset.e))));
    vueEl.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => confirmer('Supprimer cette annonce ?') && agir(async () => { await api(`/annonces/${b.dataset.s}`, { method: 'DELETE' }); annonces(); })));
  }
}

// ------------------------------------------------------------------ Mon compte
async function compte() {
  vueEl.innerHTML = `<h2>Mon compte</h2><div class="carte" style="max-width:460px"><p><b>${esc(moi.nom)}</b> — ${ROLES[moi.role]}<br><small>Identifiant : ${esc(moi.identifiant)}</small></p>
    <h3>Changer mon mot de passe</h3><form id="f"><div class="grille un"><label>Mot de passe actuel<input type="password" name="ancien" required autocomplete="current-password"></label>
    <label>Nouveau mot de passe (6 caractères minimum)<input type="password" name="nouveau" required autocomplete="new-password"></label>
    <label>Confirmer<input type="password" name="confirmation" required autocomplete="new-password"></label></div><div class="actions"><button class="btn">Changer</button></div></form></div>`;
  document.getElementById('f').onsubmit = (e) => { e.preventDefault(); agir(async () => {
    const d = lire(e.target); if (d.nouveau !== d.confirmation) throw new Error('Les deux mots de passe ne sont pas identiques.');
    await api('/auth/mot-de-passe', { method: 'POST', body: { ancien: d.ancien, nouveau: d.nouveau } }); e.target.reset(); toast('Mot de passe modifié'); }); };
}
