// demarrage.js — point d'entrée
async function demarrer() {
  try {
    const etat = await api('/auth/etat');
    if (!etat.initialise) return ecranInstallation();
    if (!etat.utilisateur) return ecranConnexion();
    await entrer(etat.utilisateur);
  } catch (e) {
    afficherEcran(`<div class="connexion carte"><div class="logo-grand">⚠️</div><h2>Impossible de joindre le serveur</h2><p class="message erreur">${esc(e.message)}</p><p>Vérifie que la fenêtre noire « demarrer.bat » est toujours ouverte.</p><button class="btn" onclick="location.reload()">Réessayer</button></div>`);
  }
}
document.addEventListener('DOMContentLoaded', demarrer);
