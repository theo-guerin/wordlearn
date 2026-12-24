# Wordlearn linguistic data

Ces ressources sont fournies localement avec l'application. Les textes saisis par l'utilisateur sont conservés dans sa propre base SQLite.

## Captures HelloChinese

Les fiches provenant de HelloChinese sont transcrites à partir des captures fournies par l'apprenant et contrôlées dans l'interface d'import. OpenAI assure la reconnaissance du texte visible. Wordlearn conserve le chinois, le pinyin et le sens confirmés par l'apprenant, avec la provenance HelloChinese dans les notes. Pour un point de grammaire, le sens décrit la fonction indiquée dans l'intitulé original, lui aussi conservé dans les notes. Les suggestions de décomposition et les phrases d'exemple sont issues de CFDICT et de Tatoeba. Les exemples des points de grammaire sont sélectionnés par l'apprenant en fonction de la construction.

## CFDICT

`cfdict.u8` est le fichier original au format CEDICT, version du 14 décembre 2024. Il est publié par Chine Informations, fondé par David Houstin, et ses contributeurs.

- [Page du projet et attribution](https://chine.in/mandarin/dictionnaire/CFDICT/)
- [Fichier original](https://chine.in/assets/cfdict/cfdict.u8)
- [Licence Creative Commons BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)

Wordlearn interprète les tons numériques du pinyin et présente les sens proposés par le fichier. Les formulations du dictionnaire restent disponibles dans l'éditeur de fiche.

## Phrases d'exemple

`examples.jsonl` provient du corpus [Tatoeba](https://tatoeba.org/fr/) — [OPUS Tatoeba v2026-07-08](https://opus.nlpl.eu/datasets/Tatoeba). Les phrases et traductions ont la licence [CC BY 2.0 FR](Tatoeba-LICENSE.txt). Chaque ligne conserve l'identifiant Tatoeba et l'auteur du texte et de sa traduction. Les textes sont sélectionnés sans réécriture automatique.

Référence OPUS — J. Tiedemann, 2012, [Parallel Data, Tools and Interfaces in OPUS](https://aclanthology.org/L12-1246/), LREC 2012. Voir également [la notice du corpus](Tatoeba-OPUS.txt).

Ces commandes permettent de reproduire la sélection avec les archives de la même version disponibles publiquement.

```sh
curl -fLO https://object.pouta.csc.fi/OPUS-Tatoeba/v2026-07-08/xml/cmn-fr.xml.gz
curl -fLO https://object.pouta.csc.fi/OPUS-Tatoeba/v2026-07-08/raw/cmn.zip
curl -fLO https://object.pouta.csc.fi/OPUS-Tatoeba/v2026-07-08/raw/fr.zip
python3 scripts/prepare-examples.py cmn-fr.xml.gz cmn.zip fr.zip
```

Le script retient les phrases courtes, les liens de traduction et les auteurs identifiables, filtre des balises de correction et les caractères répertoriés uniquement comme traditionnels dans CFDICT. Il favorise les exemples portant le tag Tatoeba `OK`. Notre sélection comprend 12 806 paires. Chaque exemple proposé requiert la vérification du sens et du contexte par l'apprenant.
