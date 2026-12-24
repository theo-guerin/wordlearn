# Wordlearn

Wordlearn est une application web de révision du chinois simplifié pour francophones. Elle utilise Rust, Axum et SQLite, ainsi qu'une interface responsive en HTML, CSS et JavaScript. Le dictionnaire, les exemples de Tatoeba et la police chinoise sont inclus. Une connexion au réseau local suffit pour étudier depuis un téléphone ou un ordinateur. L'import facultatif de captures d'écran utilise l'API OpenAI.

## Sur le Raspberry Pi

Avec Docker et Docker Compose disponibles sur le Pi (Raspberry Pi OS 64 bits recommandé), lance cette commande depuis le dossier Wordlearn.

```sh
docker compose up -d --build
```

Ouvre `http://ADRESSE_IP_DU_PI:8090` depuis tes appareils. Le port est configurable avec `WORDLEARN_PORT`. La construction est compatible avec les images Docker officielles amd64 et arm64 et s'effectue sur l'architecture de la machine. Elle emploie deux tâches de compilation par défaut, configurables avec `WORDLEARN_BUILD_JOBS`.

```sh
docker compose logs -f wordlearn
```

L'application est prévue pour un réseau local de confiance. Elle est accessible sans compte à tous les appareils pouvant atteindre le port. `WORDLEARN_BIND_ADDRESS` permet de limiter l'écoute à une adresse locale particulière du Pi.

## Utilisation

1. Dans **Ajouter**, cherche un mot en caractères chinois, en pinyin ou en français. Choisis l'entrée qui correspond au mot que tu apprends.
2. Vérifie et ajuste la prononciation, le sens, la décomposition du mot en caractères individuels et les phrases d'exemple. Tu peux choisir des sens parmi les options du dictionnaire, ajouter tes propres exemples et écrire des notes personnelles. La saisie manuelle est disponible pour les entrées absentes du dictionnaire.
3. Enregistre la fiche. Dans **Collection**, recherche, modifie et révise tes mots.
4. Dans **Réviser**, choisis l'exercice et commence une session.

Le thème sombre est activé par défaut. Le bouton **Mode sombre** permet de passer au thème clair, et chaque navigateur mémorise son choix.

Les exemples sont des suggestions que tu peux confirmer lors de l'édition. Les sens isolés des caractères peuvent différer selon leur emploi. Certaines entrées requièrent un complément manuel, notamment lorsqu'une phrase d'exemple ou un sens isolé est absent des données.

### Importer depuis HelloChinese

Pour activer l'analyse de captures d'écran, configure une clé API OpenAI dans l'environnement du serveur. Avec Docker Compose, tu peux créer un fichier `.env` à côté de `compose.yaml` contenant ces variables.

```dotenv
OPENAI_API_KEY=ta_cle_api
WORDLEARN_OPENAI_BUDGET_CENTS=100
```

Relance le conteneur après avoir configuré ces variables. En développement local, transmets-les dans l'environnement du processus `cargo run`. La clé reste sur le serveur et le fichier `.env` est ignoré par Git.

1. Dans HelloChinese, ouvre la liste des mots appris ou des points de grammaire. Affiche le chinois, le pinyin et le sens français des mots, ou les intitulés des points de grammaire.
2. Dans Wordlearn, ouvre **Ajouter → Importer depuis HelloChinese**, sélectionne **Mots** ou **Grammaire**, choisis une ou plusieurs captures PNG, JPEG ou WebP, puis lance l'analyse. La capture est transmise à OpenAI pour la transcription en détail original.
3. Vérifie le chinois, le pinyin avec les tons et le sens ou rôle grammatical. Les champs manquants, incertains ou dont la lecture diffère de CFDICT sont signalés et peuvent être corrigés. Coche les fiches à importer.
4. Wordlearn complète la décomposition avec CFDICT et, pour les fiches de vocabulaire, peut ajouter jusqu'à trois exemples Tatoeba à vérifier selon le sens. Pour la grammaire, choisis les exemples dans l'éditeur de fiche en fonction de la construction. Les fiches identiques déjà présentes sont ignorées et la source HelloChinese est indiquée dans les notes.

Un point de grammaire devient une fiche dont le chinois est la construction ou la particule étudiée et dont le sens décrit sa fonction en français. L'intitulé complet affiché dans HelloChinese est conservé dans les notes. Plusieurs emplois d'un même caractère peuvent être révisés séparément.

L'analyse utilise GPT-6.1 Terra avec la tarification standard. Le [tarif publié](https://developers.openai.com/api/docs/models/gpt-6.1-terra) est de 1 USD par million de jetons d'entrée et 5 USD par million de jetons de sortie pour les requêtes courtes. Par exemple, une analyse de 4 000 jetons d'entrée et 600 de sortie coûte environ 0,007 USD. Le nombre de jetons varie avec la résolution, le texte et le raisonnement du modèle.

Wordlearn conserve la transcription et le coût estimé dans SQLite. Une capture déjà analysée dans le même mode, identifiée par une empreinte SHA-256, est réutilisée gratuitement. Le plafond cumulatif par base de données est configurable en centimes de dollar (100 par défaut, soit 1 USD). Avant chaque analyse facturée, Wordlearn utilise le [comptage gratuit des jetons d'entrée](https://developers.openai.com/api/docs/guides/token-counting) et réserve le coût maximal de la réponse. Il rapproche ensuite cette réservation des jetons effectivement rapportés. Une demande interrompue sans réponse conserve sa réservation estimée. Le suivi utilise les tarifs standard sans remise de cache et couvre uniquement les analyses Wordlearn. Consulte la facturation OpenAI pour le montant réel du compte.

L'import nécessite un accès Internet du serveur. Seules les captures sélectionnées et les instructions de transcription sont envoyées à OpenAI. La réponse est demandée avec `store: false` et les images brutes ne sont pas enregistrées par Wordlearn. La collection, le dictionnaire et les révisions sont stockés localement.

### Exercices

- **Cartes mémoire** — vois les caractères, le pinyin ou le sens français. Après avoir révélé la réponse, indique si le mot était mémorisé ou oublié. Une réponse « Mémorisé » espace les rappels successifs de 1, 3, 7, 14, 30 et 60 jours. Une réponse « J’ai oublié » rend la fiche disponible après 10 minutes et remet le niveau de rappel à zéro.
- **Choix multiple** — retrouve le sens français, le mot chinois ou son pinyin à partir de ta collection.
- **Recomposer le mot** — sélectionne les caractères dans le bon ordre à partir du sens et du pinyin.

La planification des cartes mémoire et les compteurs de révision sont enregistrés dans SQLite et partagés entre les appareils. Les deux autres exercices affichent un score à la fin de chaque session.

## Données et sauvegarde

Docker Compose conserve les fiches et leur progression dans le volume nommé `wordlearn_data` (préfixé par le nom du projet Compose). Les données persistent lors des redémarrages et reconstructions de l'image.

Un export JSON de la collection est disponible dans l'interface. Pour une sauvegarde restaurable de la base SQLite, arrête momentanément le conteneur et conserve la totalité du dossier `/data`.

```sh
mkdir -p sauvegarde-wordlearn
docker compose stop wordlearn
docker compose cp wordlearn:/data/. ./sauvegarde-wordlearn/
docker compose start wordlearn
```

## Développement local

Lance l'application avec une chaîne Rust compatible (Rust 1.100.1 pour le Dockerfile).

```sh
cargo run --locked
```

Ouvre [http://127.0.0.1:8090](http://127.0.0.1:8090). La base de données de développement est dans `data/wordlearn.sqlite3`.

### Configuration facultative

| Variable | Défaut local | Utilité |
| --- | --- | --- |
| `WORDLEARN_LISTEN` | `127.0.0.1:8090` | Adresse et port du serveur HTTP |
| `WORDLEARN_DATABASE` | `data/wordlearn.sqlite3` | Chemin de la base SQLite |
| `WORDLEARN_DICTIONARY_DIR` | `linguistic-data` | Répertoire des ressources linguistiques |
| `WORDLEARN_STATIC_DIR` | `static` | Répertoire des fichiers statiques |
| `OPENAI_API_KEY` | absent | Clé API côté serveur pour activer l'import de captures |
| `WORDLEARN_OPENAI_BUDGET_CENTS` | `100` | Plafond cumulatif estimé des analyses en centimes de dollar américain |

```sh
cargo fmt --all -- --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
```

## Ressources linguistiques

- [CFDICT, Chine Informations](https://chine.in/mandarin/dictionnaire/CFDICT/), version du 14 décembre 2024, sous licence [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Définitions françaises et pinyin.
- [Tatoeba](https://tatoeba.org/fr/) via [OPUS](https://opus.nlpl.eu/datasets/Tatoeba), version v2026-07-08, [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/). Exemples et traductions avec attribution individuelle affichée sur chaque fiche.
- [Noto Sans SC](https://fontsource.org/fonts/noto-sans-sc), SIL Open Font License 1.1, fournie par Fontsource 5.3.2 pour l'affichage local des caractères chinois.

Les fichiers et licences sont documentés dans [linguistic-data/README.md](linguistic-data/README.md) et [static/fonts/LICENSE](static/fonts/LICENSE).
