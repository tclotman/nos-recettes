# Nos recettes

Une app partagée pour les recettes, les menus tirés au hasard et les listes de courses. Elle s'installe depuis le navigateur sur iPhone et Android, sans App Store ni Play Store, fonctionne hors ligne et n'a pas besoin d'IA.

Tout est hébergé gratuitement par GitHub, dans deux dépôts :

| Dépôt | Visibilité | Contenu |
|---|---|---|
| `nos-recettes` | public | L'app (ce dossier), servie par GitHub Pages |
| `nos-recettes-donnees` | **privé** | Les recettes, photos, menus et courses |

## Mettre en ligne (une seule fois)

**1. Créer les deux dépôts** sur [github.com/new](https://github.com/new), avec ces noms et ces visibilités, sans README ni licence.

**2. Envoyer les deux dossiers** depuis un terminal, en remplaçant `TON-COMPTE` :

```sh
cd nos-recettes
git init -b main && git add . && git commit -m "Première version"
git remote add origin https://github.com/TON-COMPTE/nos-recettes.git
git push -u origin main

cd ../nos-recettes-donnees
git init -b main && git add . && git commit -m "Mes recettes"
git remote add origin https://github.com/TON-COMPTE/nos-recettes-donnees.git
git push -u origin main
```

**3. Activer GitHub Pages** dans le dépôt `nos-recettes` : Settings, Pages, « Deploy from a branch », branche `main`, dossier `/docs`, Save. Après une ou deux minutes, l'app est à l'adresse `https://TON-COMPTE.github.io/nos-recettes/`.

**4. Créer le jeton d'accès** sur [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new) :
- Expiration : « No expiration », ou une date à laquelle tu accepteras de renvoyer une invitation à tout le monde.
- Repository access : « Only select repositories », puis **uniquement** `nos-recettes-donnees`.
- Permissions, Repository permissions, Contents : **Read and write**. Rien d'autre.

**5. Ouvrir l'app**, toucher « Je crée l'espace partagé », et entrer le dépôt (`TON-COMPTE/nos-recettes-donnees`) et le jeton.

**6. Inviter les autres** : Réglages, « Copier l'invitation ». Personne d'autre n'a besoin d'un compte GitHub.

## Ce que donne une invitation

L'invitation contient le jeton. Toute personne qui l'a peut lire, modifier et effacer le contenu de `nos-recettes-donnees`, mais ne peut toucher à aucun autre dépôt. Envoie-la seulement à des personnes de confiance et ne la publie jamais.

Pour retirer quelqu'un : supprime le jeton sur GitHub, crée-en un nouveau et renvoie une invitation aux autres. Leurs téléphones gardent leurs recettes et leurs changements en attente.

Chaque changement est un commit : rien n'est vraiment perdu, une ancienne version se retrouve dans l'historique du dépôt.

## Installer sur un téléphone

- **iPhone** : ouvrir l'invitation dans Safari et suivre les trois étapes affichées. L'app installée ne partage pas sa mémoire avec Safari, il faut donc y coller le code.
- **Android** : ouvrir l'invitation dans Chrome, rejoindre, puis menu, « Installer l'application ». L'app apparaît aussi dans le menu Partager, pour lui envoyer un lien.

## Ajouter des recettes

1. **À la main** : un ingrédient par ligne, comme `800 g de potiron (en cubes)`. Une ligne comme `Sauce :` commence une partie.
2. **Avec un assistant IA**, pour un PDF, une photo, un site ou un réel : « Copier les instructions », les coller dans l'assistant avec le document, puis coller sa réponse dans l'app.

## Comment c'est construit

```
docs/js/domain/     Règles du métier, sans interface ni réseau
  Recipe.js           Recette : types, végétarien, repas complet, saisons, ingrédients, étapes, étiquettes
  Ingredient.js       Ingrédient unique, avec son rayon
  catalog.js          Ingrédients connus : « épinards frais » et « épinard » sont le même achat
  MealPlan.js         Menu enregistré
  MealPlanner.js      Tirage au hasard sous contraintes
  ShoppingList.js     Addition des ingrédients d'un menu, par rayon
  recipeFormat.js     Format d'échange et instructions pour l'IA
docs/js/data/       Copie locale sur le téléphone et synchronisation
  GitHubStore.js      Seul fichier qui parle à GitHub
docs/js/ui/         Écrans
tests/              Tests automatiques, avec une imitation de GitHub
```

**Synchronisation.** Chaque téléphone garde une copie complète. Il vérifie les nouveautés à l'ouverture puis chaque minute, et envoie ses changements quelques secondes après les avoir faits. Git refuse un commit qui n'est pas basé sur le dernier : deux téléphones ne peuvent donc pas s'écraser. Si deux personnes modifient la même recette, les deux versions sont gardées. Pour les menus et les courses cochées, la dernière action l'emporte.

**Ajouter une caractéristique** (par exemple « sans gluten » comme vrai critère) : l'ajouter dans `Recipe.js` (constructeur et `matches`), dans le formulaire et dans les filtres. Les données existantes restent valables. Les étiquettes libres suffisent souvent.

**Changer d'hébergeur** : seul `GitHubStore.js` est à remplacer.

## Publier une modification de l'app

```sh
npm test          # facultatif
npm run stamp     # obligatoire : prévient les téléphones qu'une nouvelle version existe
git add . && git commit -m "..." && git push
```

L'app n'a aucune dépendance. La police Gabarito est distribuée sous licence SIL Open Font (`docs/fonts/OFL.txt`).
