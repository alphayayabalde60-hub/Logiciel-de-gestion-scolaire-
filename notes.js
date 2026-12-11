// notes.js — saisie des notes, bulletins (classe et individuel), impression
Object.assign(vues, { notes, bulletins });

const appreciationDe = (n) => { if (n === null || n === undefined) return ''; const l = [...(settings.appreciations || [])].sort((a, b) => b.min - a.min); return (l.find((x) => n >= x.min) || {}).texte || ''; };
const TYPES = { devoir: 'Devoir', interrogation: 'Interrogation', composition: 'Composition', autre: 'Autre' };
const periodesOpt = (avecAnnee) => (settings.periodes || []).map((p, i) => [i, p]).concat(avecAnnee ? [['annee', 'Année complète']] : []);

// ------------------------------------------------------------------ Saisie des notes
let etatNotes = { classeId: '', matiereId: '', periode: 0 };
async function notes() {
  if (!anneeActive) return sansAnnee();
  const cl = await api('/classes');
  if (!cl.length) { vueEl.innerHTML = '<h2>Notes</h2><p class="vide">Aucune classe disponible.</p>'; return; }
  if (!cl.some((c) => c._id === etatNotes.classeId)) etatNotes.classeId = cl[0]._id;
  let aff = await api(`/affectations?classeId=${etatNotes.classeId}`);
  if (role('enseignant') && moi.enseignantId) { const mes = aff.filter((a) => a.enseignantId === moi.enseignantId); if (mes.length) aff = mes; }
  if (!aff.some((a) => a.matiereId === etatNotes.matiereId)) etatNotes.matiereId = aff[0] ? aff[0].matiereId : '';
  vueEl.innerHTML = `<h2>Notes</h2>${bar(`<select id="fc">${options(cl.map((c) => [c._id, c.nom]), etatNotes.classeId)}</select>
    <select id="fm">${aff.length ? options(aff.map((a) => [a.matiereId, a.matiereNom]), etatNotes.matiereId) : '<option value="">Aucune matière</option>'}</select>
    <select id="fp">${options(periodesOpt(false), etatNotes.periode)}</select>`)}<div id="zone"></div>`;
  document.getElementById('fc').onchange = (e) => { etatNotes.classeId = e.target.value; agir(notes); };
  document.getElementById('fm').onchange = (e) => { etatNotes.matiereId = e.target.value; agir(notes); };
  document.getElementById('fp').onchange = (e) => { etatNotes.periode = Number(e.target.value); agir(notes); };
  const zone = document.getElementById('zone');
  if (!etatNotes.matiereId) { zone.innerHTML = '<p class="vide">Cette classe n\'a pas encore de matière (École → Classes → Gérer → Matières).</p>'; return; }
  const gr = await api(`/evaluations/grille?classeId=${etatNotes.classeId}&matiereId=${etatNotes.matiereId}&periode=${etatNotes.periode}`);
  const peut = gr.peutSaisir;
  zone.innerHTML = `<div class="actions" style="margin-top:0">${peut ? '<button class="btn" id="neval">+ Nouvelle évaluation</button>' : ''}<span class="espace"></span><span class="mut">${esc(gr.periodeLibelle)} · coefficient ${gr.coefficient ?? '—'}</span></div>
    ${gr.evaluations.length ? `<div class="table-zone"><table class="grille-notes"><tr><th>Élève</th>${gr.evaluations.map((e) => `<th class="c">${peut ? `<a href="#" class="lien-bleu" data-ev="${e._id}">${esc(e.titre)}</a>` : esc(e.titre)}<br><small>${TYPES[e.type]} · /${e.bareme}${e.poids !== 1 ? ' · poids ' + e.poids : ''}<br>${dateFr(e.date)}</small></th>`).join('')}<th class="c">Moyenne /20</th></tr>
      ${gr.eleves.map((el) => `<tr data-id="${el.eleveId}"><td><b>${esc(nomE(el))}</b></td>${gr.evaluations.map((e) => { const n = el.notes[e._id]; const v = n.absent ? 'abs' : n.valeur === null ? '' : String(n.valeur).replace('.', ','); return `<td class="c">${peut ? `<input data-e="${e._id}" data-b="${e.bareme}" value="${v}" inputmode="decimal" autocomplete="off">` : (v || '—')}</td>`; }).join('')}<td class="c gras" data-moy>${note(el.moyenne)}</td></tr>`).join('')}</table></div>
      ${peut ? '<p class="mut"><small>Tape la note (virgule acceptée). Écris <b>abs</b> si l\'élève était absent : l\'évaluation est alors ignorée dans sa moyenne. Laisse vide si pas encore noté.</small></p><div class="actions"><button class="btn" id="save">Enregistrer les notes</button></div>' : ''}` : '<p class="vide">Aucune évaluation pour cette période.</p>'}`;
  if (!peut) return;
  const nv = document.getElementById('neval'); nv.onclick = () => formEval(null, gr);
  zone.querySelectorAll('[data-ev]').forEach((a) => (a.onclick = (ev) => { ev.preventDefault(); formEval(gr.evaluations.find((x) => x._id === a.dataset.ev), gr); }));
  zone.querySelectorAll('input[data-e]').forEach((i) => (i.oninput = () => { const v = i.value.trim().replace(',', '.'); i.classList.toggle('hors', v !== '' && !/^abs?$/i.test(v) && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > Number(i.dataset.b))); }));
  const sv = document.getElementById('save');
  if (sv) sv.onclick = () => agir(async () => {
    if (zone.querySelector('input.hors')) throw new Error('Une note est invalide (champs en rouge) : elle doit être entre 0 et le barème.');
    for (const e of gr.evaluations) {
      const lignes = [...zone.querySelectorAll(`input[data-e="${e._id}"]`)].map((i) => { const v = i.value.trim().replace(',', '.'); return { eleveId: i.closest('tr').dataset.id, absent: /^abs?$/i.test(v), valeur: v === '' || /^abs?$/i.test(v) ? null : Number(v) }; });
      await api(`/evaluations/${e._id}`, { method: 'PUT', body: { notes: lignes } });
    }
    toast('Notes enregistrées'); notes(); });
}
function formEval(e, gr) {
  const m = modal(e ? 'Modifier l\'évaluation' : 'Nouvelle évaluation', `<form id="f"><div class="grille"><label>Titre<input name="titre" required value="${esc(e?.titre)}" placeholder="ex : Devoir 1"></label>
    <label>Type<select name="type">${options(Object.entries(TYPES), e?.type || 'devoir')}</select></label><label>Date<input type="date" name="date" value="${jourISO(e?.date) || jour()}"></label>
    <label>Notée sur (barème)<input type="number" min="1" name="bareme" value="${e?.bareme || 20}"></label><label>Poids dans la moyenne<input type="number" min="0" step="0.5" name="poids" value="${e?.poids ?? 1}"></label></div>
    <p class="mut"><small>Les notes sont ramenées sur 20. Le poids permet de compter plus une composition qu'un devoir (ex. devoir = 1, composition = 2).</small></p>
    <div class="actions"><button class="btn">Enregistrer</button>${e ? '<button type="button" class="btn danger" id="sup">Supprimer</button>' : ''}</div></form>`);
  m.el.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); agir(async () => {
    const d = lire(ev.target);
    if (e) await api(`/evaluations/${e._id}`, { method: 'PUT', body: d }); else await api('/evaluations', { method: 'POST', body: { ...d, classeId: etatNotes.classeId, matiereId: etatNotes.matiereId, periode: etatNotes.periode } });
    m.fermer(); notes(); }); };
  const s = m.el.querySelector('#sup'); if (s) s.onclick = () => confirmer('Supprimer cette évaluation et toutes ses notes ?') && agir(async () => { await api(`/evaluations/${e._id}`, { method: 'DELETE' }); m.fermer(); notes(); });
}

// ------------------------------------------------------------------ Bulletins
let etatBul = { classeId: '', periode: 0 };
async function bulletins() {
  if (!anneeActive) return sansAnnee();
  const cl = await api('/classes');
  if (!cl.length) { vueEl.innerHTML = '<h2>Bulletins</h2><p class="vide">Aucune classe disponible.</p>'; return; }
  if (!cl.some((c) => c._id === etatBul.classeId)) etatBul.classeId = cl[0]._id;
  const d = await api(`/bulletins/classe?classeId=${etatBul.classeId}&periode=${etatBul.periode}`);
  const annuel = d.periode === 'annee';
  const abr = (n) => (n.length > 11 ? n.slice(0, 10) + '.' : n);
  vueEl.innerHTML = `<h2>Bulletins et résultats</h2>${bar(`<select id="fc">${options(cl.map((c) => [c._id, c.nom]), etatBul.classeId)}</select><select id="fp">${options(periodesOpt(true), etatBul.periode)}</select><span class="espace"></span>
    <button class="btn" id="tous">🖨 Imprimer tous les bulletins</button><button class="btn sec" id="tab">🖨 Tableau</button><button class="btn sec" id="csv">Exporter CSV</button>`)}
    <div class="kpis">${carte('Effectif', d.stats.effectif)}${carte('Moyenne de la classe', note(d.stats.moyenneClasse))}${carte('Meilleure moyenne', note(d.stats.plusForte), '', 'vert')}${carte('Plus faible', note(d.stats.plusFaible), '', 'orange')}${carte(`Réussite (≥ ${settings.seuilPassage})`, d.stats.reussite === null || d.stats.reussite === undefined ? '—' : `${Math.round(d.stats.reussite)} %`)}</div>
    <div id="zoneTab" class="table-zone"><table><tr><th class="c">Rang</th><th>Élève</th>${d.matieres.map((m) => `<th class="c" title="${esc(m.nom)}">${esc(abr(m.nom))}<br><small>coef ${m.coefficient}</small></th>`).join('')}<th class="c">Moyenne</th><th>Appréciation</th>${annuel ? '<th>Décision</th>' : ''}<th class="no-print"></th></tr>
    ${d.lignes.length ? d.lignes.map((l) => `<tr class="clic" data-id="${l.eleveId}"><td class="c gras">${l.rang ? l.rang + (l.rang === 1 ? 'er' : 'e') : '—'}</td><td><b>${esc(nomE(l))}</b></td>${d.matieres.map((m) => { const v = l.moyennes[m.matiereId]; return `<td class="c ${v !== null && v !== undefined && v < settings.seuilPassage ? 'rouge-txt' : ''}">${note(v)}</td>`; }).join('')}<td class="c gras">${note(l.moyenneGenerale)}</td><td>${esc(l.appreciation)}</td>${annuel ? `<td>${l.decision ? pastille(l.decision, l.decision.startsWith('Admis') ? 'vert' : 'rouge') : ''}</td>` : ''}<td class="no-print"><button class="lien-bleu" data-id="${l.eleveId}">Bulletin</button></td></tr>`).join('') : `<tr><td colspan="${5 + d.matieres.length}" class="vide">Aucun élève dans cette classe.</td></tr>`}</table></div>
    ${d.stats.notes ? '' : '<p class="message info">Aucune note n\'a encore été saisie pour cette période.</p>'}`;
  document.getElementById('fc').onchange = (e) => { etatBul.classeId = e.target.value; agir(bulletins); };
  document.getElementById('fp').onchange = (e) => { etatBul.periode = e.target.value === 'annee' ? 'annee' : Number(e.target.value); agir(bulletins); };
  vueEl.querySelectorAll('tr.clic').forEach((tr) => (tr.onclick = () => ouvrirBulletin(d, d.lignes.find((l) => l.eleveId === tr.dataset.id))));
  document.getElementById('tab').onclick = () => {
    const m = modal(`Résultats ${esc(d.classe.nom)} — ${esc(d.periodeLibelle)}`, `<div class="actions no-print"><button class="btn" id="imp">🖨 Imprimer</button></div><div class="doc" style="max-width:none">${enteteEcole(settings)}<h2>Résultats — ${esc(d.classe.nom)} — ${esc(d.periodeLibelle)} — ${esc(d.annee)}</h2>${document.getElementById('zoneTab').innerHTML.replace(/<th class="no-print">.*?<\/th>/, '').replace(/<td class="no-print">.*?<\/td>/g, '')}</div>`, { large: true });
    m.el.querySelector('#imp').onclick = () => imprimer('Résultats');
  };
  document.getElementById('csv').onclick = () => telecharger(`resultats-${d.classe.nom}-${d.periodeLibelle}.csv`.replace(/\s+/g, '_'), [['Rang', 'Matricule', 'Nom', 'Prénom', ...d.matieres.map((m) => m.nom), 'Moyenne', 'Appréciation', ...(annuel ? ['Décision'] : [])], ...d.lignes.map((l) => [l.rang || '', l.matricule, l.nom, l.prenom, ...d.matieres.map((m) => note(l.moyennes[m.matiereId]).replace('—', '')), note(l.moyenneGenerale).replace('—', ''), l.appreciation, ...(annuel ? [l.decision || ''] : [])])].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n'));
  document.getElementById('tous').onclick = () => {
    if (!d.lignes.length) return toast('Aucun élève à imprimer.', false);
    const m = modal(`Bulletins ${esc(d.classe.nom)} — ${esc(d.periodeLibelle)}`, `<div class="actions no-print"><button class="btn" id="imp">🖨 Imprimer les ${d.lignes.length} bulletins</button><span class="mut">Un bulletin par page.</span></div><div class="bulletin-classe">${d.lignes.map((l, i) => bulletinHTML(d, l) + (i < d.lignes.length - 1 ? '<div class="saut"></div>' : '')).join('')}</div>`, { large: true });
    m.el.querySelector('#imp').onclick = () => imprimer(`Bulletins ${d.classe.nom}`);
  };
}

function bulletinHTML(d, l) {
  const obs = d.observations[l.eleveId] || { texte: '', conduite: '' }, abs = d.absences[l.eleveId] || { absent: 0, retard: 0, excuse: 0 };
  const annuel = d.periode === 'annee';
  const pts = d.matieres.map((m) => { const v = l.moyennes[m.matiereId]; return { m, v }; });
  const totCoef = pts.filter((x) => x.v !== null && x.v !== undefined).reduce((s, x) => s + x.m.coefficient, 0);
  return `<div class="doc">${enteteEcole(d.ecole)}<h2>Bulletin de notes — ${esc(d.periodeLibelle)}</h2>
    <div class="identite"><div>Élève : <b>${esc(nomE(l).toUpperCase())}</b></div><div>Matricule : <b>${esc(l.matricule)}</b></div>
    <div>Classe : <b>${esc(d.classe.nom)}</b> (effectif : ${d.stats.effectif})</div><div>Année scolaire : <b>${esc(d.annee)}</b></div>
    <div>Né(e) le : ${dateFr(l.dateNaissance)}${l.lieuNaissance ? ' à ' + esc(l.lieuNaissance) : ''}</div><div>Professeur titulaire : ${esc(d.classe.titulaireNom) || '—'}</div></div>
    <table><tr><th style="text-align:left">Matières</th><th>Coef.</th><th>Moyenne /20</th><th>Moy. classe</th><th>Min</th><th>Max</th><th style="text-align:left">Appréciation</th></tr>
    ${pts.map(({ m, v }) => `<tr><td>${esc(m.nom)}${m.enseignantNom ? `<br><small>${esc(m.enseignantNom)}</small>` : ''}</td><td style="text-align:center">${m.coefficient}</td><td style="text-align:center"><b>${note(v)}</b></td><td style="text-align:center">${note(m.moyenneClasse)}</td><td style="text-align:center">${note(m.min)}</td><td style="text-align:center">${note(m.max)}</td><td>${esc(appreciationDe(v))}</td></tr>`).join('')}
    <tr><th style="text-align:left">Total des coefficients</th><th>${totCoef}</th><th colspan="5"></th></tr></table>
    ${annuel && l.parPeriode ? `<p style="margin:8px 0">Moyennes par période : ${l.parPeriode.map((v, i) => `${esc(settings.periodes[i])} : <b>${note(v)}</b>`).join(' · ')}</p>` : ''}
    <div class="resume"><div>Moyenne générale<b>${note(l.moyenneGenerale)} / 20</b></div><div>Rang<b>${l.rang ? l.rang + (l.rang === 1 ? 'er' : 'e') + ' / ' + d.stats.effectif : '—'}</b></div><div>Moyenne de la classe<b>${note(d.stats.moyenneClasse)}</b></div><div>Appréciation<b style="font-size:13px">${esc(l.appreciation) || '—'}</b></div></div>
    <p>Absences : <b>${abs.absent}</b> · Retards : <b>${abs.retard}</b> · Absences excusées : <b>${abs.excuse}</b>${obs.conduite ? ` · Conduite : <b>${esc(obs.conduite)}</b>` : ''}</p>
    ${annuel && l.decision ? `<p style="font-size:15px">Décision du conseil de classe : <b>${esc(l.decision)}</b></p>` : ''}
    <p>Observations du professeur titulaire : ${esc(obs.texte) || '<span style="color:#888">………………………………………………………………………………</span>'}</p>
    <div class="signatures"><span>Le titulaire<br><br><br></span><span>Le/La directeur(trice)<br>${esc(d.ecole.directeur)}<br><br></span><span>Le parent / tuteur<br><br><br></span></div></div>`;
}

function ouvrirBulletin(d, l) {
  const peutObs = role('admin', 'direction', 'secretariat') || (role('enseignant') && moi.enseignantId && d.classe.titulaireId === moi.enseignantId) || role('enseignant');
  const m = modal(`Bulletin — ${esc(nomE(l))}`, `<div class="actions no-print" style="margin-top:0"><button class="btn" id="imp">🖨 Imprimer</button>${peutObs ? '<button class="btn sec" id="obs">Observations et conduite</button>' : ''}</div><div id="bd">${bulletinHTML(d, l)}</div>`, { large: true });
  m.el.querySelector('#imp').onclick = () => imprimer(`Bulletin ${nomE(l)}`);
  const o = m.el.querySelector('#obs');
  if (o) o.onclick = () => {
    const cur = d.observations[l.eleveId] || { texte: '', conduite: '' };
    const f = modal('Observations du bulletin', `<form id="f"><div class="grille un"><label>Conduite<select name="conduite">${options(['Excellente', 'Très bonne', 'Bonne', 'Assez bonne', 'Passable', 'Mauvaise'].map((x) => [x, x]), cur.conduite, '—')}</select></label><label>Observations du professeur titulaire<textarea name="texte" rows="4" maxlength="300">${esc(cur.texte)}</textarea></label></div><p class="mut"><small>Seul le professeur titulaire de la classe (ou la direction) peut écrire ces observations.</small></p><div class="actions"><button class="btn">Enregistrer</button></div></form>`);
    f.el.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); agir(async () => {
      const r = await api('/bulletins/observation', { method: 'PUT', body: { eleveId: l.eleveId, periode: d.periode, ...lire(ev.target) } });
      d.observations[l.eleveId] = { texte: r.texte, conduite: r.conduite }; f.fermer(); m.el.querySelector('#bd').innerHTML = bulletinHTML(d, l); toast('Observations enregistrées'); }); };
  };
}
// Bulletin d'un seul élève depuis sa fiche (période choisie)
async function bulletinEleve(eleveId) {
  const m = modal('Bulletin', `<div class="actions no-print" style="margin-top:0"><select id="p">${options(periodesOpt(true), etatBul.periode)}</select></div><div id="z"></div>`, { large: true });
  const charger = () => agir(async () => {
    const p = m.el.querySelector('#p').value;
    const r = await api(`/bulletins/eleve/${eleveId}?periode=${p}`);
    const d = { ...r, lignes: [r.ligne], observations: { [r.ligne.eleveId]: r.observation }, absences: { [r.ligne.eleveId]: r.absences } };
    m.el.querySelector('#z').innerHTML = `<div class="actions no-print"><button class="btn" id="imp">🖨 Imprimer</button></div>${bulletinHTML(d, r.ligne)}`;
    m.el.querySelector('#imp').onclick = () => imprimer('Bulletin');
  });
  m.el.querySelector('#p').onchange = charger; charger();
}
