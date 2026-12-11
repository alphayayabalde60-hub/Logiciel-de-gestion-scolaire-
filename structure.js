// structure.js — classes, enseignants, matières, années scolaires (+ passage), emploi du temps
Object.assign(vues, { classes, enseignants, matieres, annees, emploi });

// ------------------------------------------------------------------ Classes
async function classes() {
  if (!anneeActive) return sansAnnee();
  const l = await api('/classes');
  const g = structure();
  const voirFrais = role('admin', 'direction', 'secretariat', 'comptable');
  vueEl.innerHTML = `<h2>Classes <small class="soustitre">${esc(anneeActive.libelle)}</small></h2>
    ${g ? bar('<button class="btn" id="nouveau">+ Nouvelle classe</button>') : ''}
    <div class="table-zone"><table><tr><th>Classe</th><th>Niveau</th><th class="c">Effectif</th><th>Titulaire</th><th class="c">Matières</th>${voirFrais ? '<th class="d">Frais annuels</th>' : ''}<th></th></tr>
    ${l.length ? l.map((c) => `<tr><td><b>${esc(c.nom)}</b></td><td>${esc(c.niveau)}</td><td class="c">${c.effectif}${c.capacite ? ' / ' + c.capacite : ''}</td><td>${esc(c.titulaireNom) || '—'}</td><td class="c">${c.nbMatieres}</td>
      ${voirFrais ? `<td class="d">${argent((c.frais || []).reduce((s, f) => s + f.montant, 0))}</td>` : ''}
      <td class="actions-ligne"><button class="lien-bleu" data-f="${c._id}">${g ? 'Gérer' : 'Voir'}</button></td></tr>`).join('') : '<tr><td colspan="7" class="vide">Aucune classe. Crée la première avec « + Nouvelle classe ».</td></tr>'}</table></div>`;
  if (g) document.getElementById('nouveau').onclick = () => ficheClasse(null, []);
  vueEl.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => agir(async () => ficheClasse(l.find((c) => c._id === b.dataset.f), await api('/enseignants')))));
}

async function ficheClasse(c, ens) {
  const g = structure();
  if (!c) ens = await api('/enseignants');
  const m = modal(c ? `Classe ${esc(c.nom)}` : 'Nouvelle classe', '<div id="zone"></div>', { large: true, onFermer: classes });
  const zone = m.el.querySelector('#zone');
  const liste = ens.filter((e) => e.actif !== false);
  let frais = c && c.frais ? c.frais.map((f) => ({ ...f })) : [{ libelle: 'Scolarité', montant: 0 }];
  let onglet = 'infos';
  async function afficher() {
    const onglets = c ? `<div class="onglets"><button data-o="infos" class="${onglet === 'infos' ? 'actif' : ''}">Informations et frais</button><button data-o="mat" class="${onglet === 'mat' ? 'actif' : ''}">Matières et enseignants</button></div>` : '';
    if (onglet === 'infos') {
      zone.innerHTML = `${onglets}<form id="f"><fieldset ${g ? '' : 'disabled'} style="border:0;padding:0;margin:0"><div class="grille"><label>Nom de la classe<input name="nom" required value="${esc(c?.nom)}" placeholder="ex : 6e A"></label>
        <label>Niveau<input name="niveau" value="${esc(c?.niveau)}" placeholder="ex : 6e"></label>
        <label>Capacité (0 = illimitée)<input type="number" min="0" name="capacite" value="${c?.capacite || 0}"></label>
        <label>Professeur titulaire<select name="titulaireId">${options(liste.map((e) => [e._id, nomE(e)]), c?.titulaireId, '— Aucun —')}</select></label></div>
        ${role('admin', 'direction', 'secretariat', 'comptable') ? `<h4>Frais de scolarité (par élève, pour l'année)</h4><div id="frais"></div>${g ? '<button type="button" class="btn sec" id="ajF">+ Ajouter un frais</button>' : ''}<p class="mut"><small>Exemples : Inscription, Scolarité, Tenue, Assurance… Le total est ce que l'élève doit payer.</small></p>` : ''}
        </fieldset>${g ? '<div class="actions"><button class="btn">Enregistrer</button>' + (c ? '<button type="button" class="btn danger" id="sup">Supprimer la classe</button>' : '') + '</div>' : ''}</form>`;
      const dessiner = () => {
        const z = zone.querySelector('#frais'); if (!z) return;
        z.innerHTML = frais.map((f, i) => `<div class="barre-outils"><input data-fl="${i}" placeholder="Libellé" value="${esc(f.libelle)}" style="flex:2"><input type="number" min="0" data-fm="${i}" placeholder="Montant" value="${f.montant}" style="flex:1">${g ? `<button type="button" class="lien" data-fx="${i}">Retirer</button>` : ''}</div>`).join('') + `<b>Total : ${argent(frais.reduce((s, f) => s + (Number(f.montant) || 0), 0))}</b>`;
        z.querySelectorAll('[data-fl]').forEach((i) => (i.oninput = () => (frais[i.dataset.fl].libelle = i.value)));
        z.querySelectorAll('[data-fm]').forEach((i) => (i.onchange = () => { frais[i.dataset.fm].montant = Number(i.value) || 0; dessiner(); }));
        z.querySelectorAll('[data-fx]').forEach((b) => (b.onclick = () => { frais.splice(b.dataset.fx, 1); dessiner(); }));
      };
      dessiner();
      const aj = zone.querySelector('#ajF'); if (aj) aj.onclick = () => { frais.push({ libelle: '', montant: 0 }); dessiner(); };
      zone.querySelector('#f').onsubmit = (e) => { e.preventDefault(); if (!g) return; agir(async () => {
        const d = lire(e.target); d.frais = frais.filter((f) => f.libelle);
        if (c) { c = { ...c, ...(await api(`/classes/${c._id}`, { method: 'PUT', body: d })) }; toast('Classe enregistrée'); afficher(); }
        else { const n = await api('/classes', { method: 'POST', body: d }); m.fermer(); toast('Classe créée'); ficheClasse(n, ens); } }); };
      const sup = zone.querySelector('#sup');
      if (sup) sup.onclick = () => confirmer(`Supprimer la classe ${c.nom} ?`) && agir(async () => { await api(`/classes/${c._id}`, { method: 'DELETE' }); m.fermer(); toast('Classe supprimée'); });
    } else {
      const [aff, mats] = await Promise.all([api(`/affectations?classeId=${c._id}`), api('/matieres')]);
      const dispo = mats.filter((x) => !aff.some((a) => a.matiereId === x._id));
      zone.innerHTML = `${onglets}${g ? `<div class="barre-outils"><select id="nm"><option value="">+ Ajouter une matière…</option>${dispo.map((x) => `<option value="${x._id}">${esc(x.nom)}</option>`).join('')}</select></div>` : ''}
        <div class="table-zone"><table><tr><th>Matière</th><th>Enseignant</th><th class="c">Coefficient</th><th class="c">Heures/sem.</th>${g ? '<th></th>' : ''}</tr>
        ${aff.length ? aff.map((a) => `<tr data-a="${a.matiereId}"><td><b>${esc(a.matiereNom)}</b></td>
          <td>${g ? `<select data-k="enseignantId">${options(liste.map((e) => [e._id, nomE(e)]), a.enseignantId, '— Non défini —')}</select>` : esc(a.enseignantNom) || '—'}</td>
          <td class="c">${g ? `<input type="number" min="0" step="0.5" data-k="coefficient" value="${a.coefficient}" style="width:80px">` : a.coefficient}</td>
          <td class="c">${g ? `<input type="number" min="0" step="0.5" data-k="heuresSemaine" value="${a.heuresSemaine}" style="width:80px">` : a.heuresSemaine}</td>
          ${g ? `<td class="actions-ligne"><button class="lien" data-x="${a._id}">Retirer</button></td>` : ''}</tr>`).join('') : `<tr><td colspan="5" class="vide">Aucune matière. ${dispo.length ? '' : 'Crée d\'abord les matières dans École → Matières.'}</td></tr>`}</table></div>
        ${g ? '<p class="mut"><small>Les modifications du coefficient, de l\'enseignant et des heures sont enregistrées automatiquement.</small></p>' : ''}`;
      if (g) {
        zone.querySelector('#nm').onchange = (e) => e.target.value && agir(async () => { await api('/affectations', { method: 'PUT', body: { classeId: c._id, matiereId: e.target.value, coefficient: 1, heuresSemaine: 0 } }); afficher(); });
        zone.querySelectorAll('tr[data-a]').forEach((tr) => tr.querySelectorAll('[data-k]').forEach((i) => (i.onchange = () => agir(async () => {
          const body = { classeId: c._id, matiereId: tr.dataset.a }; tr.querySelectorAll('[data-k]').forEach((x) => (body[x.dataset.k] = x.value));
          await api('/affectations', { method: 'PUT', body }); toast('Enregistré'); }))));
        zone.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => confirmer('Retirer cette matière de la classe ?') && agir(async () => { await api(`/affectations/${b.dataset.x}`, { method: 'DELETE' }); afficher(); })));
      }
    }
    zone.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => { onglet = b.dataset.o; agir(afficher); }));
  }
  await afficher();
}

// ------------------------------------------------------------------ Enseignants
async function enseignants() {
  const l = await api('/enseignants');
  const g = structure();
  vueEl.innerHTML = `<h2>Enseignants <small class="soustitre">${l.length}</small></h2>${g ? bar('<button class="btn" id="nouveau">+ Nouvel enseignant</button>') : ''}
    <div class="table-zone"><table><tr><th>Nom</th><th>Spécialité</th><th>Téléphone</th><th>Email</th><th>État</th>${g ? '<th></th>' : ''}</tr>
    ${l.length ? l.map((e) => `<tr class="${e.actif === false ? 'inactif' : ''}"><td><b>${esc(nomE(e))}</b></td><td>${esc(e.specialite)}</td><td>${esc(e.telephone)}</td><td>${esc(e.email)}</td><td>${e.actif === false ? pastille('inactif') : pastille('actif', 'vert')}</td>
      ${g ? `<td class="actions-ligne"><button class="lien-bleu" data-c="${e._id}">Charge</button><button class="lien-bleu" data-e="${e._id}">Modifier</button><button class="lien" data-s="${e._id}">Supprimer</button></td>` : ''}</tr>`).join('') : '<tr><td colspan="6" class="vide">Aucun enseignant.</td></tr>'}</table></div>`;
  if (!g) return;
  const form = (e) => {
    const m = modal(e ? 'Modifier l\'enseignant' : 'Nouvel enseignant', `<form id="f"><div class="grille"><label>Nom<input name="nom" required value="${esc(e?.nom)}"></label><label>Prénom(s)<input name="prenom" value="${esc(e?.prenom)}"></label>
      <label>Sexe<select name="sexe">${options([['M', 'Masculin'], ['F', 'Féminin']], e?.sexe, '—')}</select></label><label>Spécialité<input name="specialite" value="${esc(e?.specialite)}" placeholder="ex : Mathématiques"></label>
      <label>Téléphone<input name="telephone" value="${esc(e?.telephone)}"></label><label>Email<input type="email" name="email" value="${esc(e?.email)}"></label></div>
      <label class="coche"><input type="checkbox" name="actif" ${e?.actif === false ? '' : 'checked'}> En activité</label><div class="actions"><button class="btn">Enregistrer</button></div></form>`);
    m.el.querySelector('#f').onsubmit = (ev) => { ev.preventDefault(); agir(async () => {
      const d = lire(ev.target); d.actif = new FormData(ev.target).has('actif');
      await api(e ? `/enseignants/${e._id}` : '/enseignants', { method: e ? 'PUT' : 'POST', body: d }); m.fermer(); enseignants(); }); };
  };
  document.getElementById('nouveau').onclick = () => form();
  vueEl.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => form(l.find((x) => x._id === b.dataset.e))));
  vueEl.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => confirmer('Supprimer cet enseignant ?') && agir(async () => { await api(`/enseignants/${b.dataset.s}`, { method: 'DELETE' }); enseignants(); })));
  vueEl.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => agir(async () => {
    const ch = await api(`/enseignants/${b.dataset.c}/charge`); const e = l.find((x) => x._id === b.dataset.c);
    modal(`Charge de ${esc(nomE(e))}`, ch.length ? `<table><tr><th>Classe</th><th>Matière</th><th class="c">Heures/sem.</th></tr>${ch.map((x) => `<tr><td>${esc(x.classe)}</td><td>${esc(x.matiere)}</td><td class="c">${x.heuresSemaine}</td></tr>`).join('')}<tr><th colspan="2">Total</th><th class="c">${ch.reduce((s, x) => s + (x.heuresSemaine || 0), 0)} h</th></tr></table>` : '<p class="vide">Aucune matière affectée cette année.</p>'); })));
}

// ------------------------------------------------------------------ Matières
async function matieres() {
  const l = await api('/matieres');
  const g = structure();
  vueEl.innerHTML = `<h2>Matières <small class="soustitre">${l.length}</small></h2>${g ? bar('<button class="btn" id="nouveau">+ Nouvelle matière</button>') : ''}
    <div class="table-zone"><table><tr><th>Matière</th><th>Code</th>${g ? '<th></th>' : ''}</tr>
    ${l.length ? l.map((x) => `<tr><td><b>${esc(x.nom)}</b></td><td>${esc(x.code)}</td>${g ? `<td class="actions-ligne"><button class="lien-bleu" data-e="${x._id}">Modifier</button><button class="lien" data-s="${x._id}">Supprimer</button></td>` : ''}</tr>`).join('') : '<tr><td colspan="3" class="vide">Aucune matière.</td></tr>'}</table></div>
    <p class="mut">Les matières sont communes à toute l'école. Le coefficient et l'enseignant se règlent ensuite classe par classe (École → Classes → Gérer).</p>`;
  if (!g) return;
  const form = (x) => {
    const m = modal(x ? 'Modifier la matière' : 'Nouvelle matière', `<form id="f"><div class="grille"><label>Nom<input name="nom" required value="${esc(x?.nom)}" placeholder="ex : Mathématiques"></label><label>Code (abrégé)<input name="code" value="${esc(x?.code)}" maxlength="10" placeholder="ex : MATH"></label></div><div class="actions"><button class="btn">Enregistrer</button></div></form>`);
    m.el.querySelector('#f').onsubmit = (e) => { e.preventDefault(); agir(async () => { await api(x ? `/matieres/${x._id}` : '/matieres', { method: x ? 'PUT' : 'POST', body: lire(e.target) }); m.fermer(); matieres(); }); };
  };
  document.getElementById('nouveau').onclick = () => form();
  vueEl.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => form(l.find((x) => x._id === b.dataset.e))));
  vueEl.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => confirmer('Supprimer cette matière ?') && agir(async () => { await api(`/matieres/${b.dataset.s}`, { method: 'DELETE' }); matieres(); })));
}

// ------------------------------------------------------------------ Années scolaires
async function annees() {
  const l = await api('/annees');
  vueEl.innerHTML = `<h2>Années scolaires</h2>${bar(`<button class="btn" id="nouveau">+ Nouvelle année</button>${role('admin') && anneeActive ? '<button class="btn sec" id="passage">➜ Passage à l\'année suivante</button>' : ''}`)}
    <div class="table-zone"><table><tr><th>Année</th><th>Début</th><th>Fin</th><th>État</th><th></th></tr>
    ${l.length ? l.map((a) => `<tr><td><b>${esc(a.libelle)}</b></td><td>${dateFr(a.debut)}</td><td>${dateFr(a.fin)}</td><td>${a.active ? pastille('année active', 'vert') : ''}</td>
      <td class="actions-ligne">${a.active ? '' : `<button class="lien-bleu" data-a="${a._id}">Activer</button>`}<button class="lien-bleu" data-e="${a._id}">Modifier</button>${a.active ? '' : `<button class="lien" data-s="${a._id}">Supprimer</button>`}</td></tr>`).join('') : '<tr><td colspan="5" class="vide">Aucune année. Crée la première (ex. 2025-2026).</td></tr>'}</table></div>
    <p class="mut">Toutes les listes (classes, élèves, notes, paiements…) concernent l'<b>année active</b>. Les anciennes années restent consultables en les activant. En fin d'année, utilise « Passage à l'année suivante » : il crée la nouvelle année, les classes et réinscrit les élèves.</p>`;
  const form = (a) => {
    const m = modal(a ? 'Modifier l\'année' : 'Nouvelle année scolaire', `<form id="f"><div class="grille"><label>Libellé<input name="libelle" required value="${esc(a?.libelle)}" placeholder="2025-2026"></label><label>Début<input type="date" name="debut" value="${jourISO(a?.debut)}"></label><label>Fin<input type="date" name="fin" value="${jourISO(a?.fin)}"></label></div><div class="actions"><button class="btn">Enregistrer</button></div></form>`);
    m.el.querySelector('#f').onsubmit = (e) => { e.preventDefault(); agir(async () => { await api(a ? `/annees/${a._id}` : '/annees', { method: a ? 'PUT' : 'POST', body: lire(e.target) }); m.fermer(); await rafraichirContexte(); annees(); }); };
  };
  document.getElementById('nouveau').onclick = () => form();
  vueEl.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => form(l.find((x) => x._id === b.dataset.e))));
  vueEl.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => agir(async () => { await api(`/annees/${b.dataset.a}/activer`, { method: 'POST' }); await rafraichirContexte(); toast('Année activée'); annees(); })));
  vueEl.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => confirmer('Supprimer cette année ?') && agir(async () => { await api(`/annees/${b.dataset.s}`, { method: 'DELETE' }); annees(); })));
  const p = document.getElementById('passage'); if (p) p.onclick = () => agir(passageAnnee);
}

async function passageAnnee() {
  const cl = await api('/classes');
  if (!cl.length) throw new Error('Aucune classe dans l\'année active : rien à faire passer.');
  const [a, b] = anneeActive.libelle.split('-').map(Number);
  const suivante = a && b ? `${a + 1}-${b + 1}` : '';
  const m = modal('Passage à l\'année suivante', `<form id="f"><p class="message info">Année de départ : <b>${esc(anneeActive.libelle)}</b>. Pour chaque classe, indique la classe d'accueil. Les classes d'accueil sont créées (avec les matières et frais) et les élèves actifs sont réinscrits. <b>Pense à faire une sauvegarde avant.</b></p>
    <div class="grille"><label>Nouvelle année<input name="libelle" required value="${suivante}"></label><label>Début<input type="date" name="debut"></label><label>Fin<input type="date" name="fin"></label></div>
    <label class="coche"><input type="checkbox" name="reprendreStructure" checked> Copier les matières, coefficients, enseignants et frais</label>
    <label class="coche"><input type="checkbox" name="filtrer" id="filtrer"> Les élèves dont la moyenne annuelle est sous ${esc(settings.seuilPassage)}/20 redoublent</label>
    <div class="table-zone"><table><tr><th>Classe actuelle</th><th>Passe en…</th><th>Niveau</th><th class="red">Redoublants vers</th></tr>
    ${cl.map((c, i) => `<tr data-i="${i}"><td><b>${esc(c.nom)}</b> <small>(${c.effectif})</small></td><td><input name="vn" value="${esc(c.nom)}"></td><td><input name="vl" value="${esc(c.niveau)}"></td><td class="red"><input name="rd" placeholder="(même classe)"></td></tr>`).join('')}</table></div>
    <p class="mut"><small>Astuce : remplace « 6e A » par « 5e A » pour faire monter la classe. Si tu coches le redoublement, laisse « Redoublants vers » vide pour garder la même classe d'accueil que l'an passé (indique le nom de la classe actuelle pour les faire redoubler).</small></p>
    <div class="actions"><button class="btn">Lancer le passage</button></div></form>`, { large: true });
  m.el.querySelector('#f').onsubmit = (e) => { e.preventDefault(); agir(async () => {
    const f = e.target, fd = new FormData(f);
    const mappings = cl.map((c, i) => { const tr = f.querySelector(`tr[data-i="${i}"]`); return { classeId: c._id, versNom: tr.querySelector('[name=vn]').value, versNiveau: tr.querySelector('[name=vl]').value, redoublantsVers: tr.querySelector('[name=rd]').value || (fd.has('filtrer') ? c.nom : '') }; });
    if (!confirmer('Lancer le passage à l\'année suivante ?')) return;
    const r = await api('/annees/passage', { method: 'POST', body: { sourceAnneeId: anneeActive._id, libelle: fd.get('libelle'), debut: fd.get('debut'), fin: fd.get('fin'), reprendreStructure: fd.has('reprendreStructure'), filtrerParMoyenne: fd.has('filtrer'), mappings } });
    m.fermer();
    modal('Passage terminé', `<p class="message succes">Année <b>${esc(r.annee)}</b> créée : ${r.classesCreees} classe(s), ${r.inscrits} élève(s) réinscrit(s), ${r.redoublants} redoublant(s).</p>${r.nonInscrits.length ? `<p class="message erreur">Non réinscrits (pas de classe de redoublement) : ${r.nonInscrits.map(esc).join(', ')}</p>` : ''}<div class="actions"><button class="btn" id="act">Activer la nouvelle année</button></div>`).el.querySelector('#act').onclick = () => agir(async () => { await api(`/annees/${r.anneeId}/activer`, { method: 'POST' }); await rafraichirContexte(); document.getElementById('modalRoot').innerHTML = ''; annees(); });
  }); };
}

// ------------------------------------------------------------------ Emploi du temps
let filtreEdt = { type: 'classe', id: '' };
async function emploi() {
  if (!anneeActive) return sansAnnee();
  const prof = role('enseignant');
  const [cl, ens] = await Promise.all([prof ? [] : api('/classes'), prof ? [] : api('/enseignants')]);
  if (!prof && !filtreEdt.id && cl[0]) filtreEdt = { type: 'classe', id: cl[0]._id };
  const q = prof ? '' : filtreEdt.id ? `?${filtreEdt.type === 'classe' ? 'classeId' : 'enseignantId'}=${filtreEdt.id}` : '';
  const cr = await api('/creneaux' + q);
  const g = structure();
  const heures = [...new Set(cr.map((c) => c.debut.slice(0, 2)))].concat(Array.from({ length: 11 }, (_, i) => String(7 + i).padStart(2, '0'))).sort().filter((h, i, t) => t.indexOf(h) === i);
  const lo = Math.min(...heures.map(Number)), hi = Math.max(...heures.map(Number));
  const rangees = []; for (let h = lo; h <= hi; h++) rangees.push(String(h).padStart(2, '0'));
  const lib = prof ? 'Mon emploi du temps' : filtreEdt.type === 'classe' ? `Classe ${(cl.find((c) => c._id === filtreEdt.id) || {}).nom || ''}` : `Enseignant ${nomE(ens.find((e) => e._id === filtreEdt.id) || {})}`;
  vueEl.innerHTML = `<h2>Emploi du temps</h2>${bar(`${prof ? '' : `<select id="type"><option value="classe" ${filtreEdt.type === 'classe' ? 'selected' : ''}>Par classe</option><option value="enseignant" ${filtreEdt.type === 'enseignant' ? 'selected' : ''}>Par enseignant</option></select>
    <select id="cible">${filtreEdt.type === 'classe' ? options(cl.map((c) => [c._id, c.nom]), filtreEdt.id) : options(ens.map((e) => [e._id, nomE(e)]), filtreEdt.id, '— Choisir —')}</select>`}
    <span class="espace"></span>${g ? '<button class="btn" id="nouveau">+ Ajouter un cours</button>' : ''}<button class="btn sec" id="imp">🖨 Imprimer</button>`)}
    <div class="edt-zone"><div class="doc" style="max-width:none;padding:12px"><h2 style="margin-top:0">${esc(lib)} — ${esc(anneeActive.libelle)}</h2><div class="edt">
    <div></div>${JOURS.slice(1).map((j) => `<div class="tete">${j}</div>`).join('')}
    ${rangees.map((h) => `<div class="heure">${h}h</div>${[1, 2, 3, 4, 5, 6].map((j) => `<div class="case">${cr.filter((c) => c.jour === j && c.debut.slice(0, 2) === h).map((c) => `<div class="cours" data-id="${c._id}"><b>${esc(c.matiereNom)}</b>${c.debut}–${c.fin}<small>${filtreEdt.type === 'classe' && !prof ? esc(c.enseignantNom) : esc(c.classeNom)}${c.salle ? ' · ' + esc(c.salle) : ''}</small></div>`).join('')}</div>`).join('')}`).join('')}
    </div></div></div>${cr.length ? '' : '<p class="vide">Aucun cours programmé pour cette sélection.</p>'}`;
  if (!prof) {
    document.getElementById('type').onchange = (e) => { filtreEdt = { type: e.target.value, id: '' }; if (e.target.value === 'classe' && cl[0]) filtreEdt.id = cl[0]._id; emploi(); };
    document.getElementById('cible').onchange = (e) => { filtreEdt.id = e.target.value; emploi(); };
  }
  document.getElementById('imp').onclick = () => imprimer('Emploi du temps');
  if (!g) return;
  const form = async (c) => {
    const m = modal(c ? 'Modifier le cours' : 'Ajouter un cours', `<form id="f"><div class="grille"><label>Classe<select name="classeId" id="fc" required>${options(cl.map((x) => [x._id, x.nom]), c?.classeId || (filtreEdt.type === 'classe' ? filtreEdt.id : ''), '— Choisir —')}</select></label>
      <label>Matière<select name="matiereId" id="fm" required></select></label>
      <label>Jour<select name="jour">${options(JOURS.slice(1).map((j, i) => [i + 1, j]), c?.jour || 1)}</select></label>
      <label>Début<input type="time" name="debut" required value="${c?.debut || '08:00'}"></label><label>Fin<input type="time" name="fin" required value="${c?.fin || '09:00'}"></label>
      <label>Salle<input name="salle" value="${esc(c?.salle)}" placeholder="ex : Salle 3"></label>
      <label>Enseignant (si différent)<select name="enseignantId">${options(ens.map((x) => [x._id, nomE(x)]), c?.enseignantId, '— Celui de la matière —')}</select></label></div>
      <p class="mut"><small>Le logiciel refuse un cours si la classe, l'enseignant ou la salle est déjà occupé à ce moment.</small></p>
      <div class="actions"><button class="btn">Enregistrer</button>${c ? '<button type="button" class="btn danger" id="sup">Supprimer</button>' : ''}</div></form>`);
    const chargerMatieres = async () => {
      const id = m.el.querySelector('#fc').value; const fm = m.el.querySelector('#fm');
      if (!id) { fm.innerHTML = '<option value="">Choisis d\'abord la classe</option>'; return; }
      const aff = await api(`/affectations?classeId=${id}`);
      fm.innerHTML = aff.length ? options(aff.map((a) => [a.matiereId, a.matiereNom]), c?.matiereId) : '<option value="">Aucune matière dans cette classe</option>';
    };
    m.el.querySelector('#fc').onchange = () => agir(chargerMatieres); await chargerMatieres();
    m.el.querySelector('#f').onsubmit = (e) => { e.preventDefault(); agir(async () => { await api(c ? `/creneaux/${c._id}` : '/creneaux', { method: c ? 'PUT' : 'POST', body: lire(e.target) }); m.fermer(); emploi(); }); };
    const s = m.el.querySelector('#sup'); if (s) s.onclick = () => confirmer('Supprimer ce cours ?') && agir(async () => { await api(`/creneaux/${c._id}`, { method: 'DELETE' }); m.fermer(); emploi(); });
  };
  document.getElementById('nouveau').onclick = () => agir(() => form());
  vueEl.querySelectorAll('.cours').forEach((d) => (d.onclick = () => agir(() => form(cr.find((x) => x._id === d.dataset.id)))));
}
