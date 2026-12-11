# 🎓 Gestion scolaire

Logiciel complet pour une école : **élèves et inscriptions**, **classes**, **enseignants**, **matières**, **emploi du temps** (avec détection des conflits), **appel / présences**, **notes et bulletins** (moyennes, rangs, appréciations, impression), **scolarité** (frais, paiements, reçus, impayés), **dépenses**, **annonces**, **comptes avec rôles**, **passage à l'année suivante**, **sauvegardes automatiques**.
Technologies : HTML, CSS, JavaScript, Node.js (Express), MongoDB (Mongoose).

## Installation sur Windows 10 (première fois)
1. Installer **Node.js LTS** : https://nodejs.org
2. Installer **MongoDB Community** (service Windows) : voir `docs/Guide-gestion-scolaire.pdf`
   (sur un vieux processeur sans AVX, prendre MongoDB 4.4). Si MongoDB ne démarre pas : `reparer-mongodb.bat`.
3. Décompresser le zip, puis **double-cliquer sur `demarrer.bat`** (Internet requis la 1ʳᵉ fois).
4. Le navigateur s'ouvre sur http://localhost:5001 → créer le compte de l'administrateur.

Les jours suivants : double-clic sur `demarrer.bat` (ou `demarrage-automatique.bat` une fois pour lancer à chaque ouverture de Windows).
Autres appareils du même Wi-Fi : utiliser l'adresse affichée dans la fenêtre noire (ex. http://192.168.1.20:5001).

## Par où commencer (école vide)
1. **Paramètres** : nom de l'école, directeur, logo, périodes (trimestres), appréciations.
2. **École → Années scolaires** : créer l'année (ex. 2026-2027).
3. **Matières**, **Enseignants**, puis **Classes** (frais + matières/coefficients/enseignants dans « Gérer »).
4. **Élèves** : créer ou importer (CSV) et inscrire dans une classe.
5. **Comptes** : créer les comptes (secrétariat, comptable, enseignants liés à leur fiche).

## Données de démonstration (facultatif, base vide seulement)
```
npm install
npm run seed -- --oui
```
Comptes créés : `admin / admin123`, `direction / direction123`, `secretariat / secretariat123`, `comptable / comptable123`, `prof / prof123` → **à supprimer avant l'usage réel** (Comptes), ou ne pas faire de démonstration sur la vraie base.

## Rôles
| | Admin | Direction | Secrétariat | Comptable | Enseignant |
|---|---|---|---|---|---|
| Élèves, inscriptions, annonces | ✔ | ✔ | ✔ | ✘ | ses élèves (lecture) |
| Appel / présences | ✔ | ✔ | ✔ | ✘ | ses classes |
| Notes | ✔ | ✔ | consultation | ✘ | ses matières |
| Bulletins | ✔ | ✔ | ✔ | ✘ | ses classes (observations : titulaire) |
| Classes, matières, enseignants, emploi du temps | ✔ | ✔ | lecture | lecture | lecture |
| Encaisser, dépenses | ✔ | ✘ | ✘ | ✔ | ✘ |
| Annuler un paiement, rapports financiers | ✔ | ✔ (annuler + lire) | ✘ | lire | ✘ |
| Paramètres, comptes, sauvegardes, journal, passage d'année | ✔ | ✘ | ✘ | ✘ | ✘ |

## Règles de calcul
- Chaque note est ramenée sur 20, pondérée par le **poids** de l'évaluation ; un élève **absent** à une évaluation est ignoré.
- Moyenne générale = moyenne des matières pondérée par les **coefficients** ; rang avec ex æquo.
- Moyenne annuelle = moyenne des périodes ayant des notes. Décision : Admis(e) si ≥ seuil de passage.
- Scolarité due = total des frais de la classe − remise ; un paiement ne peut pas dépasser le reste à payer.

## Configuration (`config.json`)
`port`, `mongoUri`, `dossierSauvegarde`, `dossierCopieSauvegarde` (ex. `E:\\copie` pour une clé USB), `sauvegardesConservees`, `dureeSessionHeures`.
Variables d'environnement possibles : `PORT`, `MONGO_URI`, `BACKUP_DIR`, `BACKUP_COPY_DIR`.

## Points techniques
- Mots de passe hachés (scrypt), sessions par cookie HttpOnly, blocage après 5 échecs, en-têtes CSP, contrôle d'origine, protection contre l'injection CSV.
- Numéros séquentiels : élèves E-000001, reçus R-000001.
- Sauvegarde JSON automatique toutes les 24 h ; restauration en tapant `RESTAURER`. Journal d'audit.
- Tests de l'API : `npm test` (avec une base MongoDB vide dans `MONGO_URI`).
