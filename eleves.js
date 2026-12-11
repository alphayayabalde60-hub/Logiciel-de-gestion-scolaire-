// eleves.js — élèves, fiche, certificat, import CSV, présences
Object.assign(vues, { eleves, presences });

// ------------------------------------------------------------------ Liste des élèves
let filtreEleves = { q: '', classeId: '', scope: 'inscrits', statut: '' };
async function eleves() {
  if (!anneeActive) return sansAnnee();
  const params = new URLSearchParams(Object.entries(filtreEleves).filter(([, v]) => v));
  const [l, cl] = await Promise.all([api('/eleves?' + params), api('/classes')]);
  const finance = role('admin', 'direction', 'comptable');
  const g = peutEleves();
  vueEleves(l, cl, finance, g);
}
function vueEleves(l, cl, finance, g) {
  vueEl.innerHTML = `<h2>Élèves <small class="soustitre">${l.length}</small></h2>
    ${bar(`<input id="q" placeholder="🔍 Nom, prénom, matricule…" value="${esc(filtreEleves.q)}">
      <select id="fc">${options(cl.map((c) => [c._id, c.nom]), filtreEleves.classeId, 'Toutes les classes')}</select>
      ${g ? `<select id="fs">${options([['inscrits', 'Inscrits cette année'], ['tous', 'Tous les élèves'], ['sans-inscription', 'Sans inscription cette année']], filtreEleves.scope)}</select>` : ''}
      <select id="ft">${options([['actif', 'Actifs'], ['sorti', 'Sortis']], filtreEleves.statut, 'Tous statuts')}</select>
      <span class="espace"></span>${g ? '<button class="btn" id="nouveau">+ Nouvel élève</button><button class="btn sec" id="importer">Importer (CSV)</button>' : ''}<a class="btn sec" href="/api/export/eleves">Exporter</a>`)}
    <div class="table-zone"><table><tr><th>Matricule</th><th>Nom et prénom</th><th class="c">Sexe</th><th class="c">Âge</th><th>Classe</th><th>Tuteur</th>${finance ? '<th class="d">Reste à payer</th>' : ''}<th></th></tr>
    ${l.length ? l.map((e) => `<tr class="clic ${e.statut === 'sorti' ? 'inactif' : ''}" data-id="${e._id}"><td>${esc(e.matricule)}</td><td><b>${esc(nomE(e))}</b>${e.redoublant ? ' ' + pastille('redoublant', 'orange') : ''}</td><td class="c">${e.sexe}</td><td class="c">${age(e.dateNaissance)}</td><td>${esc(e.classeNom) || '<span class="mut">non inscrit</span>'}</td><td>${esc(e.tuteurNom)}${e.tuteurTelephone ? ' <small class="mut">' + esc(e.tuteurTelephone) + '</small>' : ''}</td>
      ${finance ? `<td class="d">${e.reste === undefined ? '' : e.reste > 0 ? `<span class="rouge-txt">${argent(e.reste)}</span>` : pastille('soldé', 'vert')}</td>` : ''}<td class="actions-ligne"><button class="lien-bleu" data-id="${e._id}">Fiche</button></td></tr>`).join('') : '<tr><td colspan="8" class="vide">Aucun élève.</td></tr>'}</table></div>`;
  const maj = () => agir(eleves);
  document.getElementById('q').oninput = debounce((e) => { filtreEleves.q = e.target.value; maj(); }, 350);
  document.getElementById('fc').onchange = (e) => { filtreEleves.classeId = e.target.value; maj(); };
  document.getElementById('ft').onchange = (e) => { filtreEleves.statut = e.target.value; maj(); };
  const fs = document.getElementById('fs'); if (fs) fs.onchange = (e) => { filtreEleves.scope = e.target.value; maj(); };
  vueEl.querySelectorAll('tr.clic').forEach((tr) => (tr.onclick = () => agir(() => ficheEleve(tr.dataset.id))));
  if (g) { document.getElementById('nouveau').onclick = () => agir(() => formEleve(null, cl)); document.getElementById('importer').onclick = importerEleves; }
}

function champsEleve(e) {
  return `<div class="grille"><label>Nom<input name="nom" required value="${esc(e?.nom)}"></label><label>Prénom(s)<input name="prenom" required value="${esc(e?.prenom)}"></label>
    <label>Sexe<select name="sexe" required>${options([['M', 'Garçon'], ['F', 'Fille']], e?.sexe, '—')}</select></label>
    <label>Date de naissance<input type="date" name="dateNaissance" value="${jourISO(e?.dateNaissance)}"></label><label>Lieu de naissance<input name="lieuNaissance" value="${esc(e?.lieuNaissance)}"></label>
    <label>Adresse<input name="adresse" value="${esc(e?.adresse)}"></label></div>
    <h4>Parent / tuteur</h4><div class="grille"><label>Nom du tuteur<input name="tuteurNom" value="${esc(e?.tuteurNom)}"></label><label>Téléphone<input name="tuteurTelephone" value="${esc(e?.tuteurTelephone)}"></label><label>Lien (père, mère, oncle…)<input name="tuteurLien" value="${esc(e?.tuteurLien)}"></label></div>
    <label>Remarques (santé, particularités…)<textarea name="remarques" rows="2">${esc(e?.remarques)}</textarea></label>`;
}
async function formEleve(e, cl) {
  if (!cl) cl = await api('/classes');
  const m = modal(e ? 'Modifier l\'élève' : 'Nouvel élève', `<form id="f">${champsEleve(e)}
    ${e ? `<label>Statut<select name="statut">${options([['actif', 'Actif'], ['sorti', 'Sorti (a quitté l\'école)']], e.statut)}</select></label>` : `<h4>Inscription cette année (${esc(anneeActive.libelle)})</h4><div class="grille"><label>Classe<select name="classeId">${options(cl.map((c) => [c._id, `${c.nom}${c.capacite ? ` (${c.effectif}/${c.capacite})` : ''}`]), '', '— Inscrire plus tard —')}</select></label><label>Remise sur les frais (${esc(settings.devise)})<input type="number" min="0" name="remise" value="0"></label></div><label class="coche"><input type="checkbox" name="redoublant"> Redoublant</label>`}
    <div class="actions"><button class="btn">Enregistrer</button>${e && structure() ? '<button type="button" class="btn danger" id="sup">Supprimer</button>' : ''}</div></form>`, { large: true });
  m.el.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); agir(async () => {
    const d = lire(ev.target); d.redoublant = new FormData(ev.target).has('redoublant');
    if (e) { await api(`/eleves/${e._id}`, { method: 'PUT', body: d }); m.fermer(); toast('Élève modifié'); ficheEleve(e._id); }
    else { const n = await api('/eleves', { method: 'POST', body: d }); m.fermer(); toast(`Élève créé : ${n.matricule}`); eleves(); } }); };
  const s = m.el.querySelector('#sup');
  if (s) s.onclick = () => confirmer('Supprimer définitivement cet élève ? (impossible s\'il a déjà été inscrit)') && agir(async () => { await api(`/eleves/${e._id}`, { method: 'DELETE' }); document.getElementById('modalRoot').innerHTML = ''; toast('Élève supprimé'); eleves(); });
}

// ------------------------------------------------------------------ Fiche élève
async function ficheEleve(id) {
  const [d, pres, cl] = await Promise.all([api(`/eleves/${id}`), api(`/presences/eleve/${id}`).catch(() => null), api('/classes')]);
  const e = d.eleve;
  const courante = d.inscriptions.find((i) => anneeActive && i.anneeId === anneeActive._id);
  const g = peutEleves(), fin = role('admin', 'direction', 'comptable');
  const m = modal(`${esc(nomE(e))} <small class="soustitre">${esc(e.matricule)}</small>`, `
    <div class="actions no-print" style="margin-top:0">${g ? '<button class="btn sec" id="mod">Modifier</button>' : ''}${courante && role('admin', 'direction', 'secretariat', 'enseignant') ? '<button class="btn sec" id="bul">Bulletin</button>' : ''}${courante ? '<button class="btn sec" id="cert">Certificat de scolarité</button>' : ''}${courante && role('admin', 'comptable') ? '<button class="btn" id="enc">Encaisser un paiement</button>' : ''}</div>
    <div class="deux" style="margin-top:12px"><div class="carte"><h3>Identité</h3><p>${e.sexe === 'M' ? 'Garçon' : 'Fille'}${e.dateNaissance ? ` · né(e) le ${dateFr(e.dateNaissance)} (${age(e.dateNaissance)} ans)` : ''}${e.lieuNaissance ? ' à ' + esc(e.lieuNaissance) : ''}<br>${e.adresse ? 'Adresse : ' + esc(e.adresse) + '<br>' : ''}Statut : ${e.statut === 'sorti' ? pastille('sorti', 'gris') : pastille('actif', 'vert')}${e.remarques ? '<br><small class="mut">' + esc(e.remarques) + '</small>' : ''}</p></div>
    <div class="carte"><h3>Parent / tuteur</h3><p>${esc(e.tuteurNom) || '—'}${e.tuteurLien ? ' (' + esc(e.tuteurLien) + ')' : ''}<br>${e.tuteurTelephone ? '📞 ' + esc(e.tuteurTelephone) : ''}</p></div></div>
    <div class="carte"><h3>Inscriptions</h3>${d.inscriptions.length ? `<table><tr><th>Année</th><th>Classe</th>${fin ? '<th class="d">Dû</th><th class="d">Payé</th><th class="d">Reste</th>' : ''}${g ? '<th></th>' : ''}</tr>${d.inscriptions.map((i) => `<tr><td>${esc(i.anneeLibelle)}</td><td><b>${esc(i.classeNom)}</b>${i.redoublant ? ' ' + pastille('redoublant', 'orange') : ''}${i.remise ? ` <small class="mut">remise ${argent(i.remise)}</small>` : ''}</td>${fin ? `<td class="d">${argent(i.du)}</td><td class="d">${argent(i.paye)}</td><td class="d">${i.reste > 0 ? `<span class="rouge-txt">${argent(i.reste)}</span>` : pastille('soldé', 'vert')}</td>` : ''}${g && anneeActive && i.anneeId === anneeActive._id ? `<td class="actions-ligne"><button class="lien-bleu" data-ei="${i._id}">Changer</button><button class="lien" data-si="${i._id}">Désinscrire</button></td>` : g ? '<td></td>' : ''}</tr>`).join('')}</table>` : '<p class="vide">Pas encore inscrit.</p>'}
      ${g && !courante && e.statut === 'actif' ? '<div class="actions"><button class="btn" id="insc">Inscrire cette année</button></div>' : ''}</div>
    ${pres ? `<div class="carte"><h3>Présences (année en cours)</h3><p>${pastille(pres.absent + ' absence(s)', pres.absent ? 'rouge' : 'vert')} ${pastille(pres.retard + ' retard(s)', pres.retard ? 'orange' : 'gris')} ${pastille(pres.excuse + ' excusé(s)', 'bleu')} <span class="mut">sur ${pres.present + pres.absent + pres.retard + pres.excuse} appel(s)</span></p>${pres.jours.length ? `<details><summary>Détail</summary><table>${pres.jours.slice(0, 40).map((j) => `<tr><td>${dateFr(j.date)}</td><td>${STATUTS[j.statut]}</td><td>${esc(j.motif)}</td></tr>`).join('')}</table></details>` : ''}</div>` : ''}
    ${fin && d.paiements.length ? `<div class="carte"><h3>Paiements</h3><table><tr><th>Reçu</th><th>Date</th><th>Libellé</th><th class="d">Montant</th><th>Mode</th><th></th></tr>${d.paiements.map((p) => `<tr class="${p.statut === 'annule' ? 'inactif' : ''}"><td>${esc(p.numero)}</td><td>${dateFr(p.date)}</td><td>${esc(p.libelle)}</td><td class="d">${argent(p.montant)}</td><td>${MODES[p.mode]}</td><td>${p.statut === 'annule' ? pastille('annulé', 'rouge') : `<button class="lien-bleu" data-r="${p._id}">Reçu</button>`}</td></tr>`).join('')}</table></div>` : ''}`, { large: true });
  const b = (s) => m.el.querySelector(s);
  if (b('#mod')) b('#mod').onclick = () => { m.fermer(); agir(() => formEleve(e, cl)); };
  if (b('#cert')) b('#cert').onclick = () => certificat(e, courante);
  if (b('#bul')) b('#bul').onclick = () => agir(() => bulletinEleve(e._id));
  if (b('#enc')) b('#enc').onclick = () => agir(() => formPaiement(courante._id, () => { m.fermer(); ficheEleve(id); }));
  if (b('#insc')) b('#insc').onclick = () => formInscription(e, cl, () => { m.fermer(); ficheEleve(id); });
  m.el.querySelectorAll('[data-ei]').forEach((x) => (x.onclick = () => formInscription(e, cl, () => { m.fermer(); ficheEleve(id); }, d.inscriptions.find((i) => i._id === x.dataset.ei))));
  m.el.querySelectorAll('[data-si]').forEach((x) => (x.onclick = () => confirmer('Désinscrire cet élève de sa classe pour cette année ?') && agir(async () => { await api(`/inscriptions/${x.dataset.si}`, { method: 'DELETE' }); m.fermer(); ficheEleve(id); })));
  m.el.querySelectorAll('[data-r]').forEach((x) => (x.onclick = () => agir(() => recu(x.dataset.r))));
}
function formInscription(e, cl, apres, insc) {
  const m = modal(insc ? 'Modifier l\'inscription' : `Inscrire ${esc(nomE(e))}`, `<form id="f"><div class="grille"><label>Classe<select name="classeId" required>${options(cl.map((c) => [c._id, `${c.nom}${c.capacite ? ` (${c.effectif}/${c.capacite})` : ''}`]), insc?.classeId, '— Choisir —')}</select></label>
    <label>Remise (${esc(settings.devise)})<input type="number" min="0" name="remise" value="${insc?.remise || 0}"></label></div><label class="coche"><input type="checkbox" name="redoublant" ${insc?.redoublant ? 'checked' : ''}> Redoublant</label><div class="actions"><button class="btn">Enregistrer</button></div></form>`);
  m.el.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); agir(async () => {
    const d = lire(ev.target); d.redoublant = new FormData(ev.target).has('redoublant');
    if (insc) await api(`/inscriptions/${insc._id}`, { method: 'PUT', body: d }); else await api('/inscriptions', { method: 'POST', body: { ...d, eleveId: e._id } });
    m.fermer(); toast('Inscription enregistrée'); apres(); }); };
}

// ------------------------------------------------------------------ Documents : en-tête d'école, certificat
function enteteEcole(s) {
  return `<div class="doc-entete">${s.logo ? `<img src="${esc(s.logo)}" alt="">` : ''}<div class="ecole"><h1>${esc(s.ecole)}</h1><p>${esc(s.adresse)}${s.telephone ? ' · Tél : ' + esc(s.telephone) : ''}${s.email ? ' · ' + esc(s.email) : ''}</p></div></div>`;
}
function certificat(e, insc) {
  const m = modal('Certificat de scolarité', `<div class="actions no-print"><button class="btn" id="imp">🖨 Imprimer</button></div>
    <div class="doc">${enteteEcole(settings)}<h2>Certificat de scolarité</h2>
    <p style="margin:26px 0;font-size:15px;line-height:1.8">Je soussigné(e), ${esc(settings.directeur) || 'le/la directeur(trice)'}, directeur(trice) de l'établissement <b>${esc(settings.ecole)}</b>, certifie que l'élève <b>${esc(nomE(e).toUpperCase())}</b>, ${e.sexe === 'F' ? 'née' : 'né'}${e.dateNaissance ? ` le <b>${dateFr(e.dateNaissance)}</b>` : ''}${e.lieuNaissance ? ` à <b>${esc(e.lieuNaissance)}</b>` : ''}, matricule <b>${esc(e.matricule)}</b>, est régulièrement ${e.sexe === 'F' ? 'inscrite' : 'inscrit'} en classe de <b>${esc(insc.classeNom)}</b> pour l'année scolaire <b>${esc(insc.anneeLibelle)}</b>.</p>
    <p style="font-size:15px">Ce certificat est délivré pour servir et valoir ce que de droit.</p>
    <div class="signatures"><span></span><span>Fait le ${dateFr(new Date())}<br><br>Le/La directeur(trice)<br><br><br>${esc(settings.directeur)}</span></div></div>`, { large: true });
  m.el.querySelector('#imp').onclick = () => imprimer('Certificat de scolarité');
}

// ------------------------------------------------------------------ Import CSV
const ALIAS_ELEVES = {
  nom: ['nom', 'nomdefamille'], prenom: ['prenom', 'prenoms'], sexe: ['sexe', 'genre'], dateNaissance: ['datedenaissance', 'naissance', 'datenaissance', 'ne', 'nele'],
  lieuNaissance: ['lieudenaissance', 'lieunaissance', 'lieu'], tuteurNom: ['tuteur', 'parent', 'nomdututeur', 'nomtuteur', 'pere', 'mere'], tuteurTelephone: ['telephone', 'tel', 'telephonetuteur', 'contact'], classe: ['classe', 'niveau'],
};
const normCle = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
function importerEleves() {
  const m = modal('Importer des élèves', `<p class="message info">Fichier <b>CSV</b> (Excel → Enregistrer sous → CSV). Colonnes : <code>nom ; prenom ; sexe ; date de naissance ; lieu de naissance ; tuteur ; telephone ; classe</code>. Dates au format JJ/MM/AAAA, sexe M ou F. La classe doit déjà exister.</p>
    <div class="actions" style="margin-top:0"><button class="btn sec" id="modele">Télécharger le modèle</button></div>
    <label style="margin-top:12px">Fichier<input type="file" id="fichier" accept=".csv,.txt"></label><div id="apercu"></div>`);
  m.el.querySelector('#modele').onclick = () => telecharger('modele-eleves.csv', 'nom;prenom;sexe;date de naissance;lieu de naissance;tuteur;telephone;classe\r\nDiallo;Mamadou;M;12/03/2012;Bamako;Ibrahima Diallo;70000000;6e A\r\nTraoré;Aminata;F;05/07/2012;Ségou;Fatoumata Traoré;66000000;6e A\r\n');
  m.el.querySelector('#fichier').onchange = async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    const rows = parserCSV(decoderTexte(await f.arrayBuffer()));
    if (rows.length < 2) { m.el.querySelector('#apercu').innerHTML = '<p class="message erreur">Fichier vide ou illisible.</p>'; return; }
    const entete = rows[0].map(normCle), col = {};
    entete.forEach((h, i) => { for (const [c, al] of Object.entries(ALIAS_ELEVES)) if (al.includes(h) && col[c] === undefined) col[c] = i; });
    if (col.nom === undefined || col.prenom === undefined) { m.el.querySelector('#apercu').innerHTML = '<p class="message erreur">Colonnes « nom » et « prénom » introuvables dans la première ligne.</p>'; return; }
    const lignes = rows.slice(1).map((r) => Object.fromEntries(Object.keys(ALIAS_ELEVES).map((c) => [c, col[c] !== undefined ? r[col[c]] || '' : ''])));
    m.el.querySelector('#apercu').innerHTML = `<p><b>${lignes.length}</b> ligne(s) détectée(s).</p><div class="table-zone"><table><tr><th>Nom</th><th>Prénom</th><th>Sexe</th><th>Naissance</th><th>Classe</th></tr>${lignes.slice(0, 5).map((l) => `<tr><td>${esc(l.nom)}</td><td>${esc(l.prenom)}</td><td>${esc(l.sexe)}</td><td>${esc(l.dateNaissance)}</td><td>${esc(l.classe)}</td></tr>`).join('')}</table></div><div class="actions"><button class="btn" id="go">Importer ${lignes.length} élève(s)</button></div>`;
    m.el.querySelector('#go').onclick = () => agir(async () => {
      const r = await api('/eleves/import', { method: 'POST', body: { lignes } });
      m.el.querySelector('#apercu').innerHTML = `<p class="message succes">${r.crees} élève(s) créé(s).</p>${r.ignores.length ? `<p class="message erreur">${r.ignores.length} ligne(s) ignorée(s) :</p><ul>${r.ignores.slice(0, 50).map((x) => `<li>ligne ${x.ligne} : ${esc(x.raison)}</li>`).join('')}</ul>` : ''}<div class="actions"><button class="btn" id="ok">Terminer</button></div>`;
      m.el.querySelector('#ok').onclick = () => { m.fermer(); eleves(); }; });
  };
}

// ------------------------------------------------------------------ Présences
let etatPres = { classeId: '', date: jour(), onglet: 'appel' };
async function presences() {
  if (!anneeActive) return sansAnnee();
  const cl = await api('/classes');
  if (!cl.length) { vueEl.innerHTML = '<h2>Appel / présences</h2><p class="vide">Aucune classe disponible.</p>'; return; }
  if (!cl.some((c) => c._id === etatPres.classeId)) etatPres.classeId = cl[0]._id;
  vueEl.innerHTML = `<h2>Appel / présences</h2><div class="onglets"><button data-o="appel" class="${etatPres.onglet === 'appel' ? 'actif' : ''}">Faire l'appel</button><button data-o="rapport" class="${etatPres.onglet === 'rapport' ? 'actif' : ''}">Rapport d'absences</button></div>
    ${bar(`<select id="fc">${options(cl.map((c) => [c._id, c.nom]), etatPres.classeId)}</select>${etatPres.onglet === 'appel' ? `<input type="date" id="fd" max="${jour()}" value="${etatPres.date}">` : '<label>Du <input type="date" id="du"></label><label>au <input type="date" id="au"></label><button class="btn sec" id="ok">Afficher</button>'}`)}<div id="zone"></div>`;
  vueEl.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => { etatPres.onglet = b.dataset.o; agir(presences); }));
  document.getElementById('fc').onchange = (e) => { etatPres.classeId = e.target.value; agir(presences); };
  const zone = document.getElementById('zone');
  if (etatPres.onglet === 'appel') {
    document.getElementById('fd').onchange = (e) => { etatPres.date = e.target.value || jour(); agir(presences); };
    const a = await api(`/presences/appel?classeId=${etatPres.classeId}&date=${etatPres.date}`);
    zone.innerHTML = `${a.existe ? `<p class="message info">Appel déjà enregistré par ${esc(a.saisiPar)}. Tu peux le corriger.</p>` : ''}
      <div class="actions" style="margin-top:0"><button class="btn sec" id="tous">✓ Tout le monde présent</button></div>
      <div class="table-zone"><table class="appel"><tr><th>Élève</th><th>Statut</th><th>Motif</th></tr>
      ${a.eleves.length ? a.eleves.map((e) => `<tr data-id="${e.eleveId}"><td><b>${esc(nomE(e))}</b> <small class="mut">${esc(e.matricule)}</small></td><td>${Object.entries(STATUTS).map(([k, v]) => `<label><input type="radio" name="s${e.eleveId}" value="${k}" ${(e.statut || '') === k ? 'checked' : ''}> ${v}</label>`).join('')}</td><td><input data-m placeholder="Motif (facultatif)" value="${esc(e.motif)}"></td></tr>`).join('') : '<tr><td colspan="3" class="vide">Aucun élève dans cette classe.</td></tr>'}</table></div>
      ${a.eleves.length ? '<div class="actions"><button class="btn" id="save">Enregistrer l\'appel</button></div>' : ''}`;
    document.getElementById('tous').onclick = () => zone.querySelectorAll('input[value=present]').forEach((r) => (r.checked = true));
    const sv = document.getElementById('save');
    if (sv) sv.onclick = () => agir(async () => {
      const entrees = [...zone.querySelectorAll('tr[data-id]')].map((tr) => { const r = tr.querySelector('input[type=radio]:checked'); return r ? { eleveId: tr.dataset.id, statut: r.value, motif: tr.querySelector('[data-m]').value } : null; }).filter(Boolean);
      if (!entrees.length) throw new Error('Coche au moins un statut.');
      const manque = a.eleves.length - entrees.length;
      if (manque && !confirmer(`${manque} élève(s) n'ont pas de statut. Enregistrer quand même ?`)) return;
      await api('/presences/appel', { method: 'PUT', body: { classeId: etatPres.classeId, date: etatPres.date, entrees } }); toast('Appel enregistré'); });
  } else {
    const charger = () => agir(async () => {
      const q = new URLSearchParams({ classeId: etatPres.classeId, du: document.getElementById('du').value, au: document.getElementById('au').value });
      const r = await api('/presences/rapport?' + q);
      zone.innerHTML = `<p class="mut">${r.appels} appel(s) sur la période.</p><div class="table-zone"><table><tr><th>Élève</th><th class="c">Présent</th><th class="c">Absent</th><th class="c">Retard</th><th class="c">Excusé</th></tr>${r.eleves.map((e) => `<tr><td>${esc(nomE(e))}</td><td class="c">${e.present}</td><td class="c">${e.absent ? `<b class="rouge-txt">${e.absent}</b>` : 0}</td><td class="c">${e.retard}</td><td class="c">${e.excuse}</td></tr>`).join('')}</table></div>`; });
    document.getElementById('ok').onclick = charger; charger();
  }
}
