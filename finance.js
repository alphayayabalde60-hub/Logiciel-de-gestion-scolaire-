// finance.js — scolarité (situation, paiements, reçus), dépenses, rapports
Object.assign(vues, { scolarite, depenses, rapports });

const debutMois = () => { const d = new Date(); d.setDate(1); return jour(d); };
let etatSco = { onglet: 'situation', classeId: '', impayes: false, q: '', du: debutMois(), au: jour(), statut: '' };

async function scolarite() {
  if (!anneeActive) return sansAnnee();
  const ecrit = role('admin', 'comptable');
  vueEl.innerHTML = `<h2>Scolarité <small class="soustitre">${esc(anneeActive.libelle)}</small></h2><div class="onglets"><button data-o="situation" class="${etatSco.onglet === 'situation' ? 'actif' : ''}">Situation des élèves</button><button data-o="paiements" class="${etatSco.onglet === 'paiements' ? 'actif' : ''}">Paiements</button></div><div id="zone"></div>`;
  vueEl.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => { etatSco.onglet = b.dataset.o; agir(scolarite); }));
  const zone = document.getElementById('zone');
  if (etatSco.onglet === 'situation') {
    const cl = await api('/classes');
    const q = new URLSearchParams(); if (etatSco.classeId) q.set('classeId', etatSco.classeId); if (etatSco.impayes) q.set('seulement', 'impayes');
    const s = await api('/scolarite/situation?' + q);
    const txt = etatSco.q.toLowerCase();
    const l = s.lignes.filter((x) => !txt || `${x.nom} ${x.prenom} ${x.matricule}`.toLowerCase().includes(txt));
    zone.innerHTML = `<div class="kpis">${carte('Total attendu', argent(s.total.du))}${carte('Encaissé', argent(s.total.paye), s.taux === null ? '' : s.taux + ' %', 'vert')}${carte('Reste à recouvrer', argent(s.total.reste), `${s.total.nbImpayes} élève(s)`, s.total.reste ? 'orange' : 'vert')}</div>
      ${bar(`<input id="q" placeholder="🔍 Élève…" value="${esc(etatSco.q)}"><select id="fc">${options(cl.map((c) => [c._id, c.nom]), etatSco.classeId, 'Toutes les classes')}</select><label class="coche"><input type="checkbox" id="imp" ${etatSco.impayes ? 'checked' : ''}> Impayés seulement</label><span class="espace"></span><a class="btn sec" href="/api/export/impayes${etatSco.classeId ? '?classeId=' + etatSco.classeId : ''}">Exporter les impayés</a>`)}
      <div class="table-zone"><table><tr><th>Élève</th><th>Classe</th><th class="d">Dû</th><th class="d">Payé</th><th class="d">Reste</th><th>Dernier paiement</th><th>Contact</th><th></th></tr>
      ${l.length ? l.map((x) => `<tr><td><b>${esc(nomE(x))}</b><br><small class="mut">${esc(x.matricule)}</small></td><td>${esc(x.classeNom)}</td><td class="d">${argent(x.du)}</td><td class="d">${argent(x.paye)}</td><td class="d">${x.reste > 0 ? `<b class="rouge-txt">${argent(x.reste)}</b>` : pastille('soldé', 'vert')}</td><td>${x.dernierPaiement ? dateFr(x.dernierPaiement) : '—'}</td><td>${esc(x.tuteurNom)}<br><small class="mut">${esc(x.tuteurTelephone)}</small></td>
        <td class="actions-ligne">${ecrit && x.reste > 0 ? `<button class="btn" data-p="${x.inscriptionId}">Encaisser</button>` : ''}</td></tr>`).join('') : '<tr><td colspan="8" class="vide">Aucun élève.</td></tr>'}</table></div>`;
    document.getElementById('q').oninput = debounce((e) => { etatSco.q = e.target.value; agir(scolarite); }, 350);
    document.getElementById('fc').onchange = (e) => { etatSco.classeId = e.target.value; agir(scolarite); };
    document.getElementById('imp').onchange = (e) => { etatSco.impayes = e.target.checked; agir(scolarite); };
    zone.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => agir(() => formPaiement(b.dataset.p, scolarite))));
  } else {
    const p = new URLSearchParams({ du: etatSco.du, au: etatSco.au }); if (etatSco.statut) p.set('statut', etatSco.statut); if (etatSco.q) p.set('q', etatSco.q);
    const l = await api('/paiements?' + p);
    const total = l.filter((x) => x.statut === 'valide').reduce((s, x) => s + x.montant, 0);
    zone.innerHTML = `${bar(`<label>Du <input type="date" id="du" value="${etatSco.du}"></label><label>au <input type="date" id="au" value="${etatSco.au}"></label><input id="q" placeholder="🔍 Reçu, élève, classe…" value="${esc(etatSco.q)}"><select id="st">${options([['valide', 'Valides'], ['annule', 'Annulés']], etatSco.statut, 'Tous')}</select><span class="espace"></span><a class="btn sec" href="/api/export/paiements?du=${etatSco.du}&au=${etatSco.au}">Exporter</a>`)}
      <div class="kpis">${carte('Encaissé sur la période', argent(total), `${l.filter((x) => x.statut === 'valide').length} paiement(s)`, 'vert')}</div>
      <div class="table-zone"><table><tr><th>Reçu</th><th>Date</th><th>Élève</th><th>Classe</th><th>Libellé</th><th class="d">Montant</th><th>Mode</th><th>Saisi par</th><th></th></tr>
      ${l.length ? l.map((x) => `<tr class="${x.statut === 'annule' ? 'inactif' : ''}"><td>${esc(x.numero)}</td><td>${dateFr(x.date)}</td><td>${esc(x.eleveNom)}</td><td>${esc(x.classeNom)}</td><td>${esc(x.libelle)}</td><td class="d">${argent(x.montant)}</td><td>${MODES[x.mode]}</td><td>${esc(x.utilisateur)}</td>
        <td class="actions-ligne">${x.statut === 'annule' ? pastille('annulé', 'rouge') + `<br><small class="mut">${esc(x.motifAnnulation)}</small>` : `<button class="lien-bleu" data-r="${x._id}">Reçu</button>${role('admin', 'direction') ? `<button class="lien" data-a="${x._id}">Annuler</button>` : ''}`}</td></tr>`).join('') : '<tr><td colspan="9" class="vide">Aucun paiement sur cette période.</td></tr>'}</table></div>`;
    ['du', 'au'].forEach((k) => (document.getElementById(k).onchange = (e) => { etatSco[k] = e.target.value || etatSco[k]; agir(scolarite); }));
    document.getElementById('q').oninput = debounce((e) => { etatSco.q = e.target.value; agir(scolarite); }, 350);
    document.getElementById('st').onchange = (e) => { etatSco.statut = e.target.value; agir(scolarite); };
    zone.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => agir(() => recu(b.dataset.r))));
    zone.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
      const m = modal('Annuler le paiement', `<form id="f"><p class="message erreur">L'annulation est définitive : le montant sera retiré de ce que l'élève a payé. Le reçu reste visible dans la liste, marqué « annulé ».</p><label>Motif (obligatoire)<input name="motif" required maxlength="200"></label><div class="actions"><button class="btn danger">Annuler ce paiement</button></div></form>`);
      m.el.querySelector('#f').onsubmit = (e) => { e.preventDefault(); agir(async () => { await api(`/paiements/${b.dataset.a}/annuler`, { method: 'POST', body: lire(e.target) }); m.fermer(); toast('Paiement annulé'); scolarite(); }); };
    }));
  }
}

async function formPaiement(inscriptionId, apres) {
  const [s, cl] = await Promise.all([api('/scolarite/situation'), api('/classes')]);
  const x = s.lignes.find((l) => l.inscriptionId === inscriptionId);
  if (!x) throw new Error('Inscription introuvable.');
  if (x.reste <= 0) throw new Error('Cet élève a déjà tout payé.');
  const c = cl.find((k) => k._id === x.classeId);
  const libelles = ['Scolarité', 'Inscription', ...((c && c.frais) || []).map((f) => f.libelle)].filter((v, i, t) => t.indexOf(v) === i);
  const m = modal('Encaisser un paiement', `<form id="f"><p><b>${esc(nomE(x))}</b> — ${esc(x.classeNom)}<br>Dû : ${argent(x.du)} · Déjà payé : ${argent(x.paye)} · <b class="rouge-txt">Reste : ${argent(x.reste)}</b></p>
    <div class="grille"><label>Montant (${esc(settings.devise)})<input type="number" name="montant" min="1" max="${x.reste}" required value="${x.reste}"></label><label>Libellé<select name="libelle">${options(libelles.map((v) => [v, v]), 'Scolarité')}</select></label>
    <label>Mode<select name="mode">${options(Object.entries(MODES), 'especes')}</select></label><label>Date<input type="date" name="date" max="${jour()}" value="${jour()}"></label></div>
    <label>Note (facultatif)<input name="note" maxlength="200"></label><div class="actions"><button class="btn vert">Enregistrer et voir le reçu</button></div></form>`);
  m.el.querySelector('#f').onsubmit = (e) => { e.preventDefault(); agir(async () => {
    const p = await api('/paiements', { method: 'POST', body: { ...lire(e.target), inscriptionId } });
    m.fermer(); toast(`Paiement enregistré : ${p.numero}`); await recu(p._id); if (apres) apres(); }); };
}

async function recu(id) {
  const r = await api(`/paiements/${id}`);
  const p = r.paiement, e = r.eleve || {}, s = r.solde;
  const m = modal(`Reçu ${esc(p.numero)}`, `<div class="actions no-print" style="margin-top:0"><button class="btn" id="imp">🖨 Imprimer</button></div>
    <div class="doc recu-doc">${enteteEcole(r.ecole)}<h2>Reçu de paiement<br><small>N° ${esc(p.numero)}</small></h2>${p.statut === 'annule' ? '<p class="c" style="color:#b91c1c;font-size:18px"><b>— ANNULÉ —</b></p>' : ''}
    <p>Date : <b>${dateFr(p.date)}</b><br>Élève : <b>${esc(p.eleveNom)}</b> (${esc(e.matricule)})<br>Classe : <b>${esc(p.classeNom)}</b> — Année ${esc(r.annee)}${e.tuteurNom ? `<br>Versé par : ${esc(e.tuteurNom)}` : ''}</p>
    <table><tr><th style="text-align:left">Libellé</th><th>Mode</th><th style="text-align:right">Montant</th></tr><tr><td>${esc(p.libelle)}</td><td style="text-align:center">${MODES[p.mode]}</td><td style="text-align:right"><b>${argent(p.montant)}</b></td></tr></table>
    ${s ? `<p style="margin-top:8px">Total à payer : ${argent(s.du)}<br>Total payé à ce jour : ${argent(s.paye)}<br><b>Reste à payer : ${argent(s.reste)}</b></p>` : ''}
    ${p.note ? `<p><small>${esc(p.note)}</small></p>` : ''}<p>${esc(r.ecole.messageRecu)}</p>
    <div class="signatures"><span>Saisi par : ${esc(p.utilisateur)}</span><span>Cachet et signature<br><br><br></span></div></div>`);
  m.el.querySelector('#imp').onclick = () => imprimer(`Reçu ${p.numero}`);
}

// ------------------------------------------------------------------ Dépenses
let etatDep = { du: debutMois(), au: jour() };
async function depenses() {
  const l = await api(`/depenses?du=${etatDep.du}&au=${etatDep.au}`);
  const total = l.reduce((s, x) => s + x.montant, 0);
  const ecrit = role('admin', 'comptable');
  vueEl.innerHTML = `<h2>Dépenses</h2>${bar(`<label>Du <input type="date" id="du" value="${etatDep.du}"></label><label>au <input type="date" id="au" value="${etatDep.au}"></label><span class="espace"></span>${ecrit ? '<button class="btn" id="nouveau">+ Nouvelle dépense</button>' : ''}`)}
    <div class="kpis">${carte('Total des dépenses', argent(total), `${l.length} opération(s)`, 'orange')}</div>
    <div class="table-zone"><table><tr><th>Date</th><th>Catégorie</th><th>Libellé</th><th class="d">Montant</th><th>Saisi par</th>${ecrit ? '<th></th>' : ''}</tr>
    ${l.length ? l.map((x) => `<tr><td>${dateFr(x.date)}</td><td>${esc(x.categorie)}</td><td>${esc(x.libelle)}</td><td class="d">${argent(x.montant)}</td><td>${esc(x.utilisateur)}</td>${ecrit ? `<td class="actions-ligne"><button class="lien" data-s="${x._id}">Supprimer</button></td>` : ''}</tr>`).join('') : '<tr><td colspan="6" class="vide">Aucune dépense sur cette période.</td></tr>'}</table></div>`;
  ['du', 'au'].forEach((k) => (document.getElementById(k).onchange = (e) => { etatDep[k] = e.target.value || etatDep[k]; agir(depenses); }));
  if (!ecrit) return;
  document.getElementById('nouveau').onclick = () => {
    const m = modal('Nouvelle dépense', `<form id="f"><div class="grille"><label>Catégorie<input name="categorie" list="cats" placeholder="ex : Salaires, Fournitures…"><datalist id="cats">${['Salaires', 'Fournitures', 'Entretien', 'Électricité / eau', 'Transport', 'Autre'].map((c) => `<option>${c}</option>`).join('')}</datalist></label>
      <label>Libellé<input name="libelle" required maxlength="150"></label><label>Montant (${esc(settings.devise)})<input type="number" name="montant" min="1" required></label><label>Date<input type="date" name="date" max="${jour()}" value="${jour()}"></label></div><div class="actions"><button class="btn">Enregistrer</button></div></form>`);
    m.el.querySelector('#f').onsubmit = (e) => { e.preventDefault(); agir(async () => { await api('/depenses', { method: 'POST', body: lire(e.target) }); m.fermer(); depenses(); }); };
  };
  vueEl.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => confirmer('Supprimer cette dépense ?') && agir(async () => { await api(`/depenses/${b.dataset.s}`, { method: 'DELETE' }); depenses(); })));
}

// ------------------------------------------------------------------ Rapports
let etatRap = { du: debutMois(), au: jour() };
async function rapports() {
  const r = await api(`/rapports/finance?du=${etatRap.du}&au=${etatRap.au}`);
  const tab = (o, titre) => { const e = Object.entries(o); return `<div class="carte"><h3>${titre}</h3>${e.length ? `<table>${e.map(([k, v]) => `<tr><td>${esc(MODES[k] || k)}</td><td class="d">${argent(v)}</td></tr>`).join('')}</table>` : '<p class="vide">—</p>'}</div>`; };
  vueEl.innerHTML = `<h2>Rapport financier</h2>${bar(`<label>Du <input type="date" id="du" value="${etatRap.du}"></label><label>au <input type="date" id="au" value="${etatRap.au}"></label><span class="espace"></span><button class="btn sec" id="imp">🖨 Imprimer</button>`)}
    <div class="kpis">${carte('Recettes', argent(r.recettes), `${r.nbPaiements} paiement(s)`, 'vert')}${carte('Dépenses', argent(r.depenses), '', 'orange')}${carte('Solde de la période', argent(r.solde), 'recettes − dépenses', r.solde >= 0 ? 'vert' : 'rouge')}</div>
    <div class="deux">${tab(r.parMode, 'Recettes par mode de paiement')}${tab(r.parLibelle, 'Recettes par type de frais')}</div>
    <div class="deux">${tab(r.parCategorie, 'Dépenses par catégorie')}<div class="carte"><h3>Situation de l'année ${esc(r.annee.libelle)}</h3><table><tr><td>Total attendu</td><td class="d">${argent(r.annee.du)}</td></tr><tr><td>Total encaissé</td><td class="d">${argent(r.annee.paye)}</td></tr><tr><td><b>Reste à recouvrer</b></td><td class="d"><b>${argent(r.annee.reste)}</b></td></tr><tr><td>Taux de recouvrement</td><td class="d">${r.annee.taux === null ? '—' : r.annee.taux + ' %'}</td></tr></table></div></div>
    <div class="carte"><h3>Recouvrement par classe</h3><table><tr><th>Classe</th><th class="d">Attendu</th><th class="d">Payé</th><th class="d">Reste</th><th class="d">Taux</th></tr>${r.parClasse.map((c) => `<tr><td>${esc(c.classe)}</td><td class="d">${argent(c.du)}</td><td class="d">${argent(c.paye)}</td><td class="d">${argent(c.reste)}</td><td class="d">${c.du ? Math.round((c.paye / c.du) * 100) + ' %' : '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="vide">—</td></tr>'}</table></div>`;
  ['du', 'au'].forEach((k) => (document.getElementById(k).onchange = (e) => { etatRap[k] = e.target.value || etatRap[k]; agir(rapports); }));
  document.getElementById('imp').onclick = () => imprimer('Rapport financier');
}
