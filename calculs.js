// calculs.js — fonctions pures : moyennes, rangs, appréciations, soldes, conflits d'horaire
const arrondi = (n, d = 2) => (n === null || n === undefined || Number.isNaN(n) ? null : Math.round(n * 10 ** d) / 10 ** d);

// notes d'une évaluation indexées par élève
function indexerNotes(ev) {
  const m = new Map();
  for (const n of ev.notes || []) m.set(String(n.eleveId), n);
  return m;
}

// Moyenne /20 d'un élève dans une matière : moyenne pondérée (poids) des notes ramenées sur 20 ; absent = ignoré
function moyenneMatiere(evals, eleveId) {
  let somme = 0, poids = 0;
  for (const ev of evals) {
    const n = ev._idx.get(String(eleveId));
    if (n && !n.absent && typeof n.valeur === 'number' && Number.isFinite(n.valeur)) {
      somme += (n.valeur / ev.bareme) * 20 * ev.poids;
      poids += ev.poids;
    }
  }
  return poids > 0 ? somme / poids : null;
}

const moyennePonderee = (paires) => {
  let s = 0, c = 0;
  for (const [m, coef] of paires) if (m !== null && coef > 0) { s += m * coef; c += coef; }
  return c > 0 ? s / c : null;
};
const moyenneSimple = (vals) => { const v = vals.filter((x) => x !== null && x !== undefined); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };

// Rang avec ex æquo (comparaison sur 2 décimales). Retourne Map eleveId -> rang
function rangs(lignes) {
  const valides = lignes.filter((l) => l.moyenneGenerale !== null).map((l) => ({ id: l.eleveId, m: arrondi(l.moyenneGenerale) }));
  const r = new Map();
  for (const v of valides) r.set(v.id, 1 + valides.filter((w) => w.m > v.m).length);
  return r;
}

function appreciation(moy, liste) {
  if (moy === null || moy === undefined) return '';
  const tri = [...(liste || [])].sort((a, b) => b.min - a.min);
  const t = tri.find((x) => arrondi(moy) >= x.min);
  return t ? t.texte : '';
}

/**
 * Calcule les moyennes d'une classe.
 * eleves: [{_id}], affectations: [{matiereId, coefficient}], evaluations: évaluations de la classe (toutes périodes)
 * periode: nombre (0..n-1) ou 'annee' ; nbPeriodes
 */
function calculerClasse({ eleves, affectations, evaluations, periode, nbPeriodes, seuil, appreciations }) {
  evaluations.forEach((ev) => { if (!ev._idx) ev._idx = indexerNotes(ev); });
  const periodes = periode === 'annee' ? [...Array(nbPeriodes).keys()] : [Number(periode)];
  const parPeriode = periodes.map((p) => {
    const rows = new Map();
    for (const el of eleves) {
      const moy = {};
      for (const af of affectations) {
        const evs = evaluations.filter((ev) => ev.periode === p && String(ev.matiereId) === String(af.matiereId));
        moy[String(af.matiereId)] = moyenneMatiere(evs, el._id);
      }
      rows.set(String(el._id), { moy, generale: moyennePonderee(affectations.map((af) => [moy[String(af.matiereId)], af.coefficient])) });
    }
    return rows;
  });
  const lignes = eleves.map((el) => {
    const id = String(el._id);
    const moyennes = {};
    for (const af of affectations) {
      const k = String(af.matiereId);
      moyennes[k] = arrondi(moyenneSimple(parPeriode.map((rows) => rows.get(id).moy[k])));
    }
    const generale = periode === 'annee'
      ? moyenneSimple(parPeriode.map((rows) => rows.get(id).generale))
      : parPeriode[0].get(id).generale;
    return { eleveId: id, moyennes, moyenneGenerale: arrondi(generale), parPeriode: periode === 'annee' ? parPeriode.map((rows) => arrondi(rows.get(id).generale)) : undefined };
  });
  const r = rangs(lignes);
  lignes.forEach((l) => {
    l.rang = r.get(l.eleveId) || null;
    l.appreciation = appreciation(l.moyenneGenerale, appreciations);
    if (periode === 'annee') l.decision = l.moyenneGenerale === null ? '' : l.moyenneGenerale >= seuil ? 'Admis(e)' : 'Non admis(e)';
  });
  const matieres = affectations.map((af) => {
    const k = String(af.matiereId);
    const vals = lignes.map((l) => l.moyennes[k]).filter((v) => v !== null);
    return { matiereId: k, coefficient: af.coefficient, moyenneClasse: arrondi(moyenneSimple(vals)), min: vals.length ? Math.min(...vals) : null, max: vals.length ? Math.max(...vals) : null };
  });
  const gens = lignes.map((l) => l.moyenneGenerale).filter((v) => v !== null);
  return {
    lignes, matieres, effectif: eleves.length, notes: gens.length,
    moyenneClasse: arrondi(moyenneSimple(gens)), plusForte: gens.length ? Math.max(...gens) : null, plusFaible: gens.length ? Math.min(...gens) : null,
    reussite: gens.length ? Math.round((gens.filter((g) => g >= seuil).length / gens.length) * 100) : null,
  };
}

// Solde d'une inscription : dû = somme des frais de la classe − remise ; payé = paiements valides
function solde(classe, inscription, paiements) {
  const frais = (classe && classe.frais) || [];
  const brut = frais.reduce((s, f) => s + (f.montant || 0), 0);
  const du = Math.max(0, brut - (inscription.remise || 0));
  const paye = paiements.filter((p) => p.statut === 'valide').reduce((s, p) => s + p.montant, 0);
  return { brut, remise: inscription.remise || 0, du, paye, reste: Math.max(0, du - paye), trop: Math.max(0, paye - du) };
}

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const chevauche = (d1, f1, d2, f2) => d1 < f2 && d2 < f1;

// Retourne la liste des conflits entre un créneau et les créneaux existants du même jour
function conflits(c, existants) {
  const out = [];
  for (const e of existants) {
    if (String(e._id) === String(c._id) || e.jour !== c.jour || !chevauche(c.debut, c.fin, e.debut, e.fin)) continue;
    if (String(e.classeId) === String(c.classeId)) out.push({ type: 'classe', existant: e });
    if (c.enseignantId && e.enseignantId && String(e.enseignantId) === String(c.enseignantId)) out.push({ type: 'enseignant', existant: e });
    if (c.salle && e.salle && c.salle.trim().toLowerCase() === e.salle.trim().toLowerCase()) out.push({ type: 'salle', existant: e });
  }
  return out;
}

module.exports = { arrondi, moyenneMatiere, moyennePonderee, moyenneSimple, rangs, appreciation, calculerClasse, solde, HEURE, chevauche, conflits, indexerNotes };
