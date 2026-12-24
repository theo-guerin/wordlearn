# Wordlearn

Wordlearn est une application web de révision du chinois simplifié pour francophones. Elle utilise Rust, Axum et SQLite, ainsi qu'une interface responsive en HTML, CSS et JavaScript. Toutes les ressources linguistiques et la police chinoise sont incluses. Une connexion au réseau local suffit pour étudier depuis un téléphone ou un ordinateur.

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
