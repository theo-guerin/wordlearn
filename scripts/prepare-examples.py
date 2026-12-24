#!/usr/bin/env python3
"""Extract short Mandarin–French sentence pairs and their attribution from OPUS Tatoeba."""

import argparse
import gzip
import json
import re
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path


LICENSE = "CC BY 2.0 FR"


def traditional_only(cfdict):
    traditional, simplified = set(), set()
    for line in cfdict.read_text(encoding="utf-8").splitlines():
        if line.startswith("#"):
            continue
        match = re.match(r"^(\S+)\s+(\S+)\s+\[", line)
        if match and len(match[1]) == len(match[2]) == 1:
            if match[1] != match[2]:
                traditional.add(match[1])
            simplified.add(match[2])
    return traditional - simplified


def simple_chinese(text, excluded):
    # Keep the original text. Exclude characters that CFDICT records exclusively
    # as traditional, rather than automatically changing ambiguous characters.
    return (3 <= len(text) <= 25 and not any(char in excluded for char in text)
            and not any(char.isascii() and char.isalpha() for char in text))


def records(archive, document, wanted):
    path = "Tatoeba/raw/" + document.removesuffix(".gz")
    result = {}
    with archive.open(path) as file:
        for _, element in ET.iterparse(file, events=("end",)):
            if element.tag != "s":
                continue
            identifier = element.get("id")
            if identifier in wanted:
                tags = {tag.strip().casefold() for tag in element.get("tags", "").split(";")}
                owner = element.get("user")
                text = "".join(element.itertext()).strip()
                flagged = any(tag.startswith("@") or tag in {
                    "vulgar", "offensive", "archaic", "obsolete", "incorrect", "nsfw",
                } for tag in tags)
                if owner and text and not flagged:
                    result[identifier] = (text, owner, "ok" in tags)
            element.clear()
    return result


def prepare(links_path, chinese_path, french_path, excluded):
    with gzip.open(links_path) as links:
        groups = ET.parse(links).getroot()
    pairs = {}
    with zipfile.ZipFile(chinese_path) as chinese, zipfile.ZipFile(french_path) as french:
        for group in groups:
            identifiers = [link.get("xtargets", "").split(";") for link in group]
            identifiers = [(pair[0], pair[1]) for pair in identifiers
                           if len(pair) == 2 and all(value.isdecimal() for value in pair)]
            zh = records(chinese, group.attrib["fromDoc"], {pair[0] for pair in identifiers})
            fr = records(french, group.attrib["toDoc"], {pair[1] for pair in identifiers})
            for sentence_id, translation_id in identifiers:
                if sentence_id not in zh or translation_id not in fr:
                    continue
                hanzi, author, chinese_ok = zh[sentence_id]
                translation, translator, french_ok = fr[translation_id]
                if not simple_chinese(hanzi, excluded) or len(translation) > 160:
                    continue
                # Prefer short sentences and positive Tatoeba review tags.
                score = len(hanzi) + 3 * (not chinese_ok) + 3 * (not french_ok)
                key = (hanzi, translation)
                row = {
                    "hanzi": hanzi,
                    "pinyin": "",
                    "french": translation,
                    "source": {
                        "sentence_id": int(sentence_id),
                        "translation_id": int(translation_id),
                        "author": author,
                        "translator": translator,
                        "sentence_license": LICENSE,
                        "translation_license": LICENSE,
                    },
                }
                if key not in pairs or score < pairs[key][0]:
                    pairs[key] = (score, row)
    return [row for _, row in sorted(pairs.values(), key=lambda pair: (pair[0], len(pair[1]["french"])))]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("links", type=Path, help="OPUS cmn-fr.xml.gz")
    parser.add_argument("chinese", type=Path, help="OPUS raw/cmn.zip")
    parser.add_argument("french", type=Path, help="OPUS raw/fr.zip")
    parser.add_argument("--cfdict", type=Path, default=Path("linguistic-data/cfdict.u8"))
    parser.add_argument("--output", type=Path, default=Path("linguistic-data/examples.jsonl"))
    args = parser.parse_args()
    rows = prepare(args.links, args.chinese, args.french, traditional_only(args.cfdict))
    with args.output.open("w", encoding="utf-8") as file:
        for row in rows:
            file.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{len(rows)} sentence pairs")


if __name__ == "__main__":
    main()
