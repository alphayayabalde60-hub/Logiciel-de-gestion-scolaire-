// admin.js — paramètres, comptes, sauvegardes, journal (administrateur)
Object.assign(vues, { parametres, comptes, sauvegardes, journal });
const tableVide = (n, msg) => `<tr><td colspan="${n}" class="vide">${msg}</td></tr>`;

async function parametres() {
  const s = await api('/settings');
  let periodes = [...s.periodes], appr = s.appreciations.map((a) => ({ ...a })).sort((a, b) => b.min - a.min), logo = s.logo || '';
  vueEl.innerHTML = `<h2>Paramètres de l'école</h2><form id="f" class="carte" style="max-width:760px"><h3>Établissement</h3><div class="grille">
    <label>Nom de l'école<input name="ecole" required value="${esc(s.ecole)}"></label><label>Directeur / Directrice<input name="directeur" value="${esc(s.directeur)}"></label>
    <label>Adresse<input name="adresse" value="${esc(s.adresse)}"></label><label>Téléphone<input name="telephone" value="${esc(s.telephone)}"></label>
    <label>Email<input name="email" value="${esc(s.email)}"></label><label>Devise<input name="devise" required value="${esc(s.devise)}"></label></div>
    <div class="grille un"><label>Message en bas des reçus<input name="messageRecu" value="${esc(s.messageRecu)}"></label><label>Logo (PNG/JPG, 300 Ko maximum)<input type="file" id="logo" accept="image/png,image/jpeg"></label></div><div id="apLogo"></div>
    <h3>Notes et bulletins</h3><div class="grille"><label>Moyenne minimale de passage (/20)<input type="number" step="0.5" min="0" max="20" name="seuilPassage" value="${s.seuilPassage}"></label></div>
    <h4>Périodes de l'année</h4><div id="per"></div><button type="button" class="btn sec" id="ajP">+ Ajouter une période</button>
    <p class="mut"><small>Trimestres ou semestres (6 maximum). Attention : retirer une période après avoir saisi des notes les rend inaccessibles.</small></p>
    <h4>Appréciations selon la moyenne</h4><div id="apr"></div><button type="button" class="btn sec" id="ajA">+ Ajouter une ligne</button>
    <div class="actions"><button class="btn">Enregistrer</button></div></form>`;
  const dessiner = () => {
    document.getElementById('per').innerHTML = periodes.map((p, i) => `<div class="barre-outils"><input data-p="${i}" value="${esc(p)}" style="width:240px"><button type="button" class="lien" data-px="${i}">Retirer</button></div>`).join('');
    document.getElementById('apr').innerHTML = appr.map((a, i) => `<div class="barre-outils"><span>À partir de</span><input type="number" step="0.5" min="0" max="20" data-am="${i}" value="${a.min}" style="width:90px"><span>/20 →</span><input data-at="${i}" value="${esc(a.texte)}" style="width:220px"><button type="button" class="lien" data-ax="${i}">Retirer</button></div>`).join('');
    vueEl.querySelectorAll('[data-p]').forEach((i) => (i.oninput = () => (periodes[i.dataset.p] = i.value)));
    vueEl.querySelectorAll('[data-px]').forEach((b) => (b.onclick = () => { if (periodes.length > 1) { periodes.splice(b.dataset.px, 1); dessiner(); } }));
    vueEl.querySelectorAll('[data-am]').forEach((i) => (i.oninput = () => (appr[i.dataset.am].min = Number(i.value))));
    vueEl.querySelectorAll('[data-at]').forEach((i) => (i.oninput = () => (appr[i.dataset.at].texte = i.value)));
    vueEl.querySelectorAll('[data-ax]').forEach((b) => (b.onclick = () => { appr.splice(b.dataset.ax, 1); dessiner(); }));
    const ap = document.getElementById('apLogo');
    ap.innerHTML = logo ? `<img src="${logo}" alt="logo" style="max-height:70px"> <button type="button" class="lien" id="rmLogo">Retirer le logo</button>` : '';
    const r = document.getElementById('rmLogo'); if (r) r.onclick = () => { logo = ''; dessiner(); };
  };
  dessiner();
  document.getElementById('ajP').onclick = () => { if (periodes.length < 6) { periodes.push(''); dessiner(); } };
  document.getElementById('ajA').onclick = () => { appr.push({ min: 0, texte: '' }); dessiner(); };
  document.getElementById('logo').onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 300 * 1024) { toast('Image trop lourde (300 Ko maximum).', false); e.target.value = ''; return; }
    const lec = new FileReader(); lec.onload = () => { logo = lec.result; dessiner(); }; lec.readAsDataURL(f);
  };
  document.getElementById('f').onsubmit = (e) => { e.preventDefault(); agir(async () => {
    const d = lire(e.target); d.periodes = periodes.filter((p) => p.trim()); d.appreciations = appr.filter((a) => a.texte.trim()); d.logo = logo;
    settings = await api('/settings', { method: 'PUT', body: d });
    document.getElementById('nomEcole').textContent = settings.ecole; document.title = settings.ecole + ' — Gestion scolaire';
    toast('Paramètres enregistrés'); }); };
}

async function comptes() {
  const [l, ens] = await Promise.all([api('/utilisateurs'), api('/enseignants')]);
  vueEl.innerHTML = `<h2>Comptes utilisateurs</h2><div class="barre-outils"><button class="btn" id="nouveau">+ Nouveau compte</button></div>
    <div class="carte"><b>Rôles :</b> <u>Administrateur</u> = tout. <u>Direction</u> = tout sauf paramètres, comptes et sauvegardes. <u>Secrétariat</u> = élèves, inscriptions, appel, annonces, bulletins. <u>Comptable</u> = scolarité, paiements, dépenses, rapports. <u>Enseignant</u> = ses classes uniquement : appel, notes de ses matières, emploi du temps (relie son compte à sa fiche enseignant).</div>
    <div class="table-zone"><table><tr><th>Nom</th><th>Identifiant</th><th>Rôle</th><th>Dernière connexion</th><th>État</th><th></th></tr>
    ${l.map((u) => `<tr class="${u.actif ? '' : 'inactif'}"><td><b>${esc(u.nom)}</b></td><td>${esc(u.identifiant)}</td><td>${ROLES[u.role]}${u.role === 'enseignant' && !u.enseignantId ? ' ' + pastille('non relié', 'orange') : ''}</td><td>${u.derniereConnexion ? dateHeure(u.derniereConnexion) : '—'}</td><td>${u.actif ? pastille('actif', 'vert') : pastille('désactivé')}</td>
      <td class="actions-ligne"><button class="lien-bleu" data-e="${u._id}">Modifier</button>${u._id !== moi.id ? `<button class="lien" data-s="${u._id}">Supprimer</button>` : ''}</td></tr>`).join('')}</table></div>`;
  const form = (u) => {
    const m = modal(u ? 'Modifier le compte' : 'Nouveau compte', `<form id="f"><div class="grille"><label>Nom complet<input name="nom" required value="${esc(u?.nom)}"></label>
      <label>Identifiant<input name="identifiant" required ${u ? 'disabled' : ''} value="${esc(u?.identifiant)}"></label>
      <label>Rôle<select name="role" id="role">${options(Object.entries(ROLES), u?.role || 'secretariat')}</select></label>
      <label id="lens">Fiche enseignant liée<select name="enseignantId">${options(ens.map((e) => [e._id, nomE(e)]), u?.enseignantId, '— Choisir —')}</select></label>
      <label>${u ? 'Nouveau mot de passe (vide = inchangé)' : 'Mot de passe (6 caractères minimum)'}<input type="password" name="motDePasse" ${u ? '' : 'required'} autocomplete="new-password"></label></div>
      ${u ? `<label class="coche"><input type="checkbox" name="actif" ${u.actif ? 'checked' : ''}> Compte actif</label>` : ''}<div class="actions"><button class="btn">Enregistrer</button></div></form>`);
    const basc = () => (m.el.querySelector('#lens').hidden = m.el.querySelector('#role').value !== 'enseignant');
    m.el.querySelector('#role').onchange = basc; basc();
    m.el.querySelector('#f').onsubmit = (e) => { e.preventDefault(); agir(async () => {
      const fd = new FormData(e.target); const d = Object.fromEntries(fd);
      if (u) { d.actif = fd.has('actif'); if (!d.motDePasse) delete d.motDePasse; delete d.identifiant; }
      if (d.role !== 'enseignant') delete d.enseignantId;
      await api(u ? '/utilisateurs/' + u._id : '/utilisateurs', { method: u ? 'PUT' : 'POST', body: d });
      m.fermer(); toast('Compte enregistré'); comptes(); }); };
  };
  document.getElementById('nouveau').onclick = () => form(null);
  vueEl.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => form(l.find((u) => u._id === b.dataset.e))));
  vueEl.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => { if (confirmer('Supprimer ce compte définitivement ?')) agir(async () => { await api('/utilisateurs/' + b.dataset.s, { method: 'DELETE' }); comptes(); }); }));
}

const taille = (o) => (o > 1048576 ? (o / 1048576).toFixed(1) + ' Mo' : Math.max(1, Math.round(o / 1024)) + ' Ko');
async function sauvegardes() {
  const r = await api('/sauvegardes');
  vueEl.innerHTML = `<h2>Sauvegardes</h2><div class="carte"><p>Le logiciel sauvegarde <b>automatiquement</b> toutes les 24 h. Fais aussi une sauvegarde manuelle avant tout gros changement (passage d'année, import…), et <b>copie régulièrement les fichiers sur une clé USB</b> : si l'ordinateur tombe en panne, c'est ce qui sauve les données de l'école.</p>
    <p>Dossier : <code>${esc(r.dossier)}</code>${r.copie ? `<br>Copie automatique : <code>${esc(r.copie)}</code>` : ''}</p><div class="actions"><button class="btn" id="sauv">Sauvegarder maintenant</button></div></div>
    <div class="table-zone"><table><tr><th>Fichier</th><th>Date</th><th>Taille</th><th></th></tr>${r.sauvegardes.map((s) => `<tr><td>${esc(s.nom)}</td><td>${dateHeure(s.date)}</td><td>${taille(s.taille)}</td>
      <td class="actions-ligne"><a class="lien-bleu" href="/api/sauvegardes/${encodeURIComponent(s.nom)}/telecharger">Télécharger</a><button class="lien" data-r="${esc(s.nom)}">Restaurer</button></td></tr>`).join('') || tableVide(4, 'Aucune sauvegarde.')}</table></div>`;
  document.getElementById('sauv').onclick = () => agir(async () => { await api('/sauvegardes', { method: 'POST' }); toast('Sauvegarde créée'); sauvegardes(); });
  vueEl.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => {
    const c = prompt(`ATTENTION : toutes les données actuelles seront remplacées par celles de\n${b.dataset.r}\n(une sauvegarde de sécurité est faite avant).\n\nTape RESTAURER pour confirmer :`);
    if (c !== 'RESTAURER') return;
    agir(async () => { await api('/sauvegardes/' + encodeURIComponent(b.dataset.r) + '/restaurer', { method: 'POST', body: { confirmation: c } }); alert('Restauration terminée. Reconnecte-toi.'); location.reload(); });
  }));
}

async function journal() {
  const l = await api('/journal?limite=300');
  vueEl.innerHTML = `<h2>Journal d'activité <small class="soustitre">300 dernières actions</small></h2><div class="table-zone"><table><tr><th>Date</th><th>Utilisateur</th><th>Action</th><th>Détails</th></tr>
    ${l.map((j) => `<tr><td>${dateHeure(j.date)}</td><td>${esc(j.utilisateur)}</td><td>${esc(j.action)}</td><td>${esc(j.details)}</td></tr>`).join('') || tableVide(4, 'Vide.')}</table></div>`;
}
