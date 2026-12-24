import { api, button, dueLabel, el, errorNotice, fold, hanCharacters, hanzi, inputField, isDue, linkButton, pageHeader, sectionHeading, toast } from "./ui.js";
import { renderGames } from "./games.js";
import { renderHelloChinese } from "./hellochinese.js";

const main = document.getElementById("main");
const state = { cards: [] };
let routeNumber = 0;
let disposePage = null;

function navigate(path) {
  if (location.hash === `#${path}`) renderRoute();
  else location.hash = path;
}

function setNavigation(section) {
  for (const link of document.querySelectorAll(".navigation a")) {
    if (link.dataset.section === section) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

async function loadCollection() {
  const collection = await api("/api/cards");
  state.cards = collection.cards;
}

async function renderRoute() {
  const current = ++routeNumber;
  disposePage?.();
  disposePage = null;
  const [route, id] = (location.hash.slice(1) || "collection").split("/");
  const section = route === "mot" || route === "modifier" ? "collection" : route;
  setNavigation(section);
  main.replaceChildren(el("p", { class: "loading", role: "status" }, "Chargement…"));
  window.scrollTo(0, 0);
  try {
    if (route === "sources") {
      renderSources();
    } else if (route === "ajouter" && id === "hellochinese") {
      const [settings, collection] = await Promise.all([
        api("/api/hellochinese/status"), api("/api/cards"),
      ]);
      if (current !== routeNumber) return;
      disposePage = renderHelloChinese(main, settings, collection.cards);
    } else if (route === "ajouter") {
      renderAdd();
    } else if (route === "mot" || route === "modifier") {
      if (!id || !/^\d+$/.test(id)) throw new Error("Fiche introuvable.");
      const card = await api(`/api/cards/${id}`);
      if (current !== routeNumber) return;
      if (route === "mot") renderCardDetail(card);
      else openEditor({ card });
    } else {
      await loadCollection();
      if (current !== routeNumber) return;
      if (route === "reviser") renderGames(main, state.cards, renderRoute);
      else renderCollection();
    }
  } catch (error) {
    if (current !== routeNumber) return;
    main.replaceChildren(pageHeader("Impossible de charger la page"), errorNotice(error.message),
      el("div", { class: "section inline" }, button("Réessayer", renderRoute), linkButton("Ma collection", "#collection")));
  }
}

function missingDetails(card) {
  return card.examples.length === 0 || card.breakdown.some(character => !character.pinyin || !character.meaning);
}

function metric(value, label, detail = "", onClick = null) {
  const content = [el("strong", {}, value), el("span", {}, label), detail && el("small", {}, detail)];
  return onClick ? el("button", { class: "metric due-metric", type: "button", onClick }, content) : el("div", { class: "metric" }, content);
}

function renderCollection() {
  const cards = state.cards;
  const due = cards.filter(isDue).length;
  const consolidated = cards.filter(card => card.stage >= 3).length;
  const header = pageHeader("Ma collection", "Ton vocabulaire en chinois simplifié.", [linkButton("+ Ajouter un mot", "#ajouter", "primary")]);
  const metrics = el("section", { class: "metrics", "aria-label": "Progression" },
    metric(cards.length, cards.length === 1 ? "Mot" : "Mots", "Dans ta collection"),
    metric(due, "À réviser", "Révisions disponibles", () => navigate("reviser")),
    metric(consolidated, "Consolidées", "3 rappels réussis ou plus"),
  );
  main.replaceChildren(header, metrics);

  const section = el("section", { class: "section" });
  section.append(sectionHeading("Mes fiches"));
  main.append(section);

  if (!cards.length) {
    section.append(el("div", { class: "panel empty-state" },
      el("div", { class: "empty-copy" }, el("h2", {}, "Commence par un mot"),
        el("p", {}, "Cherche en chinois, en pinyin ou en français. Choisis une définition pour créer ta première fiche."),
        linkButton("Ajouter mon premier mot", "#ajouter", "primary")),
      el("div", { class: "empty-preview", "aria-label": "Exemple de décomposition" },
        el("span", { class: "small muted" }, "Exemple de fiche"), hanzi("火车", "sample-word"),
        el("p", { class: "pinyin" }, "huǒ chē"), el("p", {}, "train"),
        el("div", { class: "preview-components" },
          el("div", {}, hanzi("火"), el("small", {}, "huǒ · feu")),
          el("div", {}, hanzi("车"), el("small", {}, "chē · véhicule")),
        )),
    ));
    return;
  }

  const query = el("input", { type: "search", class: "search-input", placeholder: "Chercher un mot, une traduction…", "aria-label": "Chercher dans la collection" });
  const count = el("p", { class: "small muted", "aria-live": "polite" });
  const list = el("div", { class: "word-grid" });
  const tools = el("div", { class: "collection-tools" }, query, count);
  section.append(tools, list);

  function draw() {
    const text = fold(query.value.trim());
    const pinyinQuery = text.replace(/\s+/g, "");
    const filtered = cards.filter(card => fold(card.hanzi).includes(text) || fold(card.meaning).includes(text) ||
      fold(card.pinyin).replace(/\s+/g, "").includes(pinyinQuery));
    count.textContent = `${filtered.length} ${filtered.length === 1 ? "fiche" : "fiches"}`;
    list.replaceChildren(...filtered.map(wordCard));
    if (!filtered.length) list.append(el("div", { class: "panel empty-notice span-all" }, el("p", {}, "Aucune fiche ne correspond à ta recherche.")));
  }
  query.addEventListener("input", draw);
  draw();

  section.append(el("div", { class: "collection-footer" }, button("Exporter la collection (JSON)", exportCollection, "ghost small-button")));
}

function wordCard(card) {
  return el("button", { class: "word-card", type: "button", onClick: () => navigate(`mot/${card.id}`) },
    el("div", { class: "between" }, hanzi(card.hanzi, "word"),
      missingDetails(card) && el("span", { class: "badge incomplete" }, "À compléter")),
    el("div", { class: "pinyin" }, card.pinyin),
    el("div", { class: "translation" }, card.meaning),
    el("div", { class: "card-footer" }, el("span", {}, `${card.breakdown.length} ${card.breakdown.length === 1 ? "caractère" : "caractères"}`),
      el("span", { class: `badge ${isDue(card) ? "due" : "waiting"}` }, dueLabel(card))),
  );
}

function exportCollection() {
  const content = JSON.stringify({ version: 1, exported_at: new Date().toISOString(), cards: state.cards }, null, 2);
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const link = el("a", { href: url, download: `wordlearn-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Export de ta collection prêt.");
}

function backLink(href, text = "Retour à ma collection") {
  return el("a", { class: "back-link", href }, "← ", text);
}

function sourceText(example) {
  const source = example.source;
  if (!source) return null;
  const sentence = el("a", { href: `https://tatoeba.org/fr/sentences/show/${source.sentence_id}`, target: "_blank", rel: "noreferrer" }, source.author);
  const translation = el("a", { href: `https://tatoeba.org/fr/sentences/show/${source.translation_id}`, target: "_blank", rel: "noreferrer" }, source.translator);
  const licenses = source.sentence_license === source.translation_license ? source.sentence_license : `${source.sentence_license} / ${source.translation_license}`;
  return el("p", { class: "source-text" }, "D’après Tatoeba · ", sentence, " / ", translation, ` · ${licenses}`);
}

function renderCardDetail(card) {
  const header = pageHeader("Ma fiche", "", [linkButton("Modifier", `#modifier/${card.id}`), button("Supprimer", deleteCard, "ghost")]);
  const status = card.reviews === 0 ? "Nouvelle fiche" : card.stage === 0 ? "À retravailler" : `Niveau de rappel ${card.stage}/6`;
  const dots = el("div", { class: "stage-dots", "aria-hidden": true }, Array.from({ length: 6 }, (_, index) => el("span", { class: index < card.stage ? "filled" : "" })));
  const hero = el("section", { class: "panel detail-hero" },
    el("div", {}, hanzi(card.hanzi, "big-word"),
      el("p", { class: "pinyin" }, card.pinyin), el("p", { class: "meaning" }, card.meaning)),
    el("div", { class: "detail-progress" }, el("strong", {}, status), dots,
      el("span", { class: "small muted" }, `Prochaine révision · ${dueLabel(card)}`)),
  );

  const decomposition = el("section", { class: "section" },
    sectionHeading("Décomposition", "Sens des caractères pris individuellement."),
    el("div", { class: "decomp-grid" }, card.breakdown.map(character =>
      el("article", { class: "character-tile" }, hanzi(character.hanzi),
        el("div", { class: "pinyin" }, character.pinyin || "Pinyin à compléter"),
        el("p", { class: "character-meaning" }, character.meaning || "Sens à compléter")))),
  );

  const examples = el("section", { class: "section" }, sectionHeading("Exemples", `${card.examples.length} ${card.examples.length === 1 ? "phrase" : "phrases"}`));
  if (card.examples.length) {
    examples.append(el("div", { class: "panel examples-display" }, card.examples.map(example =>
      el("article", { class: "example-display" }, hanzi(example.hanzi),
        example.pinyin && el("p", { class: "pinyin" }, example.pinyin), el("p", {}, example.french), sourceText(example)))));
  } else {
    examples.append(el("div", { class: "panel empty-notice" }, el("p", {}, "Ajoute des exemples pour retrouver ce mot en contexte."),
      linkButton("Compléter la fiche", `#modifier/${card.id}`, "secondary")));
  }

  main.replaceChildren(backLink("#collection"), header, hero, decomposition, examples);
  if (card.notes) main.append(el("section", { class: "section" }, sectionHeading("Mes notes"), el("div", { class: "panel note-text" }, card.notes)));

  async function deleteCard() {
    if (!window.confirm(`Supprimer la fiche « ${card.hanzi} » et sa progression ?`)) return;
    try {
      await api(`/api/cards/${card.id}`, { method: "DELETE" });
      toast("Fiche supprimée.");
      navigate("collection");
    } catch (error) {
      toast(error.message);
    }
  }
}

function renderAdd() {
  let query = "";
  const search = inputField("Mot en chinois, pinyin ou sens français", "", value => { query = value; },
    { type: "search", name: "q", maxlength: 100, required: true, placeholder: "火车, huǒ chē, train…", autocomplete: "off" });
  const submit = button("Rechercher", null, "primary", { type: "submit" });
  const results = el("div", { class: "section lookup-results", "aria-live": "polite" });
  const form = el("form", { class: "lookup-form", onSubmit: findWords }, search.element, submit);
  const panel = el("section", { class: "panel lookup-panel" }, form,
    el("div", { class: "between" }, el("p", { class: "small muted" }, "Dictionnaire local CFDICT"),
      button("Saisir manuellement", () => openEditor({ initialWord: hanCharacters(query).length ? query.trim() : "" }), "ghost small-button")));
  main.replaceChildren(pageHeader("Ajouter un mot", "Choisis une entrée du dictionnaire pour préparer ta fiche.",
    [linkButton("Importer depuis HelloChinese", "#ajouter/hellochinese")]), panel, results);

  let searchNumber = 0;
  async function findWords(event) {
    event.preventDefault();
    const text = query.trim();
    if (!text) return;
    const request = ++searchNumber;
    submit.disabled = true;
    results.replaceChildren(el("p", { class: "loading", role: "status" }, "Recherche dans le dictionnaire…"));
    try {
      const matches = await api(`/api/dictionary?${new URLSearchParams({ q: text })}`);
      if (!results.isConnected || request !== searchNumber) return;
      if (!matches.length) {
        results.replaceChildren(el("div", { class: "panel empty-notice" }, el("h2", {}, "Aucun résultat"),
          el("p", {}, "Tu peux saisir le mot et sa traduction à la main."),
          button("Créer une fiche", () => openEditor({ initialWord: hanCharacters(text).length ? text.trim() : "" }))));
        return;
      }
      results.replaceChildren(sectionHeading("Résultats", `${matches.length} ${matches.length === 1 ? "entrée" : "entrées"}`),
        ...matches.map(candidate => el("button", { class: "lookup-result", type: "button", onClick: () => openEditor({ candidate }) },
          el("div", {}, hanzi(candidate.hanzi), el("span", { class: "pinyin" }, candidate.pinyin)),
          el("div", { class: "candidate-meaning" }, candidate.meanings.slice(0, 4).join(" / ")),
          el("span", { class: "choose" }, "Choisir →"))));
    } catch (error) {
      if (results.isConnected && request === searchNumber) results.replaceChildren(errorNotice(error.message));
    } finally {
      if (request === searchNumber) submit.disabled = false;
    }
  }
}

function emptyExample() {
  return { hanzi: "", pinyin: "", french: "", source: null };
}

function openEditor({ card = null, candidate = null, initialWord = "" }) {
  const draft = card ? structuredClone({
    hanzi: card.hanzi, pinyin: card.pinyin, meaning: card.meaning,
    breakdown: card.breakdown, examples: card.examples, notes: card.notes,
  }) : {
    hanzi: candidate?.hanzi || initialWord,
    pinyin: candidate?.pinyin || "",
    meaning: candidate?.meanings[0] || "",
    breakdown: [], examples: [], notes: "",
  };
  const editor = { draft, readings: [], exampleSuggestions: [], expandedExamples: new Set(), suggestionsOpen: false, loading: false, saving: false };
  alignBreakdown(editor);

  const word = inputField("Chinois simplifié", draft.hanzi, value => {
    const changed = draft.hanzi !== value;
    draft.hanzi = value;
    if (changed) {
      alignBreakdown(editor);
      editor.readings = [];
      editor.exampleSuggestions = [];
      editor.suggestionStatus.textContent = "Actualise les suggestions après avoir modifié le mot.";
      renderBreakdown(editor);
      renderExampleEditor(editor);
    }
  }, { lang: "zh-Hans", class: "hanzi", required: true, maxlength: 48, autocomplete: "off", placeholder: "火车" });
  const pinyin = inputField("Pinyin", draft.pinyin, value => {
    draft.pinyin = value;
  }, { required: true, maxlength: 180, autocomplete: "off", placeholder: "huǒ chē" });
  const meaning = inputField("Sens en français", draft.meaning, value => { draft.meaning = value; }, { required: true, maxlength: 2000, rows: 2, placeholder: "train" }, "", true);
  const notes = inputField("Aide-mémoire ou remarque", draft.notes, value => { draft.notes = value; }, { maxlength: 4000, rows: 3, placeholder: "Tes propres repères…" }, "", true);

  const dictionaryChoices = candidate && candidate.meanings.length > 1 ? el("div", { class: "stack span-all" },
    el("p", { class: "small muted" }, "Choisir un sens du dictionnaire ou conserver plusieurs sens"),
    el("div", { class: "meaning-options" }, candidate.meanings.map(sense => button(sense, () => {
      draft.meaning = sense;
      meaning.control.value = sense;
    }, "meaning-choice", { class: "meaning-choice" })))) : null;
  const fields = el("div", { class: "fields" }, word.element, pinyin.element,
    el("div", { class: "span-all" }, meaning.element), dictionaryChoices);

  editor.suggestionStatus = el("p", { class: "small muted", role: "status" }, "Les suggestions utilisent les sens du dictionnaire français.");
  editor.refreshButton = button("Actualiser les suggestions", () => refreshSuggestions(editor, false), "secondary");
  editor.breakdownArea = el("div", { class: "breakdown-edit" });
  editor.examplesArea = el("div", { class: "stack" });
  editor.addExample = button("+ Ajouter une phrase", () => {
    if (draft.examples.length < 12) {
      const example = emptyExample();
      draft.examples.push(example);
      editor.expandedExamples.add(example);
      renderExampleEditor(editor);
      editor.examplesArea.querySelector('.example-edit:last-of-type textarea')?.focus();
    }
  }, "secondary");
  editor.message = el("div", { hidden: true });
  editor.saveButton = button(card ? "Enregistrer les modifications" : "Enregistrer la fiche", null, "primary", { type: "submit" });

  const form = el("form", { class: "editor", onSubmit: save },
    el("section", { class: "panel" }, sectionHeading("Le mot"), fields),
    el("section", { class: "panel" }, sectionHeading("Décomposition", "Sens des caractères individuels.", [editor.refreshButton]),
      editor.suggestionStatus, editor.breakdownArea,
      el("p", { class: "small muted" }, "Les champs déjà renseignés sont conservés. Tu peux choisir un autre sens ou les corriger.")),
    el("section", { class: "panel" }, sectionHeading("Exemples", "Des phrases courtes pour retenir le mot en contexte."), editor.examplesArea, editor.addExample),
    el("section", { class: "panel" }, sectionHeading("Mes notes"), notes.element),
    editor.message,
    el("div", { class: "editor-actions" }, button("Annuler", card ? () => navigate(`mot/${card.id}`) : renderAdd, "secondary"), editor.saveButton),
  );
  editor.form = form;
  main.replaceChildren(card ? backLink(`#mot/${card.id}`, "Retour à la fiche") : button("← Retour à la recherche", renderAdd, "ghost"),
    pageHeader(card ? "Modifier la fiche" : "Nouvelle fiche", "Vérifie les informations avant d’enregistrer le mot."), form);
  window.scrollTo(0, 0);
  renderBreakdown(editor);
  renderExampleEditor(editor);
  if (draft.hanzi.trim() && (candidate || card || initialWord)) refreshSuggestions(editor, Boolean(candidate));

  async function save(event) {
    event.preventDefault();
    if (editor.saving || editor.loading) return;
    editor.message.hidden = true;
    alignBreakdown(editor);
    const incompleteExample = draft.examples.some(example => !example.hanzi.trim() || !example.french.trim());
    if (incompleteExample) {
      showEditorError(editor, "Complète ou retire les exemples vides avant d’enregistrer.");
      return;
    }
    editor.saving = true;
    editor.saveButton.disabled = true;
    try {
      const saved = await api(card ? `/api/cards/${card.id}` : "/api/cards", {
        method: card ? "PUT" : "POST", body: card ? { ...draft, revision: card.revision } : draft,
      });
      if (!form.isConnected) return;
      toast(card ? "Fiche mise à jour." : "Mot ajouté à ta collection.");
      navigate(`mot/${saved.id}`);
    } catch (error) {
      if (form.isConnected) showEditorError(editor, error.message);
    } finally {
      editor.saving = false;
      editor.saveButton.disabled = false;
    }
  }
}

function showEditorError(editor, message) {
  editor.message.replaceChildren(errorNotice(message));
  editor.message.hidden = false;
  editor.message.scrollIntoView({ block: "nearest" });
}

function alignBreakdown(editor) {
  const previous = editor.draft.breakdown;
  editor.draft.breakdown = hanCharacters(editor.draft.hanzi).map((character, index) =>
    previous[index]?.hanzi === character ? previous[index] : { hanzi: character, pinyin: "", meaning: "" });
}

async function refreshSuggestions(editor, fillExamples) {
  if (editor.loading) return;
  const word = editor.draft.hanzi.trim();
  const pinyin = editor.draft.pinyin.trim();
  if (!hanCharacters(word).length) {
    editor.suggestionStatus.textContent = "Saisis d’abord un mot en caractères chinois.";
    return;
  }
  editor.loading = true;
  editor.refreshButton.disabled = true;
  editor.saveButton.disabled = true;
  editor.suggestionStatus.textContent = "Recherche des caractères et des exemples…";
  try {
    const suggestions = await api(`/api/suggestions?${new URLSearchParams({ hanzi: word, pinyin })}`);
    if (!editor.form.isConnected) return;
    if (editor.draft.hanzi.trim() !== word || editor.draft.pinyin.trim() !== pinyin) {
      editor.suggestionStatus.textContent = "Le mot a changé. Actualise les suggestions.";
      return;
    }
    editor.readings = suggestions.breakdown;
    editor.draft.breakdown = suggestions.breakdown.map((suggested, index) => {
      const previous = editor.draft.breakdown[index];
      return { hanzi: suggested.hanzi, pinyin: previous?.pinyin || suggested.pinyin, meaning: previous?.meaning || suggested.meaning };
    });
    editor.exampleSuggestions = suggestions.examples;
    if (fillExamples && !editor.draft.examples.length) editor.draft.examples = structuredClone(suggestions.examples.slice(0, 3));
    editor.suggestionStatus.textContent = "Décomposition mise à jour. Sélectionne les lectures et les sens qui te conviennent.";
    renderBreakdown(editor);
    renderExampleEditor(editor);
  } catch (error) {
    if (editor.form.isConnected) editor.suggestionStatus.textContent = error.message;
  } finally {
    editor.loading = false;
    editor.refreshButton.disabled = false;
    editor.saveButton.disabled = editor.saving;
  }
}

function renderBreakdown(editor) {
  const rows = editor.draft.breakdown.map((character, index) => {
    const pinyin = inputField("Pinyin", character.pinyin, value => { character.pinyin = value; }, { maxlength: 180, placeholder: "À compléter" });
    const meaning = inputField("Sens du caractère", character.meaning, value => { character.meaning = value; }, { maxlength: 1500, placeholder: "À compléter" });
    let alternatives = null;
    const suggested = editor.readings[index];
    if (suggested?.hanzi === character.hanzi && suggested.readings.length) {
      const readings = suggested.readings.flatMap(reading => reading.meanings.map(sense => ({ pinyin: reading.pinyin, meaning: sense })));
      const select = el("select", { "aria-label": `Autres sens de ${character.hanzi}` },
        el("option", { value: "" }, "Choisir une lecture ou un sens"),
        readings.map((reading, choice) => el("option", { value: choice }, `${reading.pinyin} · ${reading.meaning}`)),
      );
      select.addEventListener("change", () => {
        if (select.value === "") return;
        const selected = readings[Number(select.value)];
        character.pinyin = selected.pinyin;
        character.meaning = selected.meaning;
        pinyin.control.value = character.pinyin;
        meaning.control.value = character.meaning;
        select.value = "";
      });
      alternatives = el("div", { class: "alternatives" }, select);
    }
    return el("div", { class: "character-edit" }, hanzi(character.hanzi, "glyph"), pinyin.element, meaning.element, alternatives);
  });
  editor.breakdownArea.replaceChildren(...rows);
  if (!rows.length) editor.breakdownArea.append(el("p", { class: "muted small" }, "Les caractères apparaîtront lorsque tu auras saisi le mot."));
}

function sameExample(a, b) {
  if (a.source && b.source) return a.source.sentence_id === b.source.sentence_id && a.source.translation_id === b.source.translation_id;
  return a.hanzi === b.hanzi && a.french === b.french;
}

function renderExampleEditor(editor) {
  const examples = editor.draft.examples;
  const rows = examples.map((example, index) => {
    const expanded = editor.expandedExamples.has(example);
    const remove = button("Retirer", () => {
      editor.expandedExamples.delete(example);
      examples.splice(index, 1);
      renderExampleEditor(editor);
    }, "ghost small-button", { "aria-label": `Retirer la phrase ${index + 1}` });
    if (!expanded) {
      const edit = button("Modifier", () => {
        editor.expandedExamples.add(example);
        renderExampleEditor(editor);
      }, "secondary small-button", { "aria-label": `Modifier la phrase ${index + 1}` });
      return el("article", { class: "example-edit example-compact" },
        el("div", { class: "example-summary" }, hanzi(example.hanzi),
          example.pinyin && el("p", { class: "pinyin small" }, example.pinyin), el("p", {}, example.french)),
        el("div", { class: "inline example-compact-actions" }, edit, remove), sourceText(example));
    }
    const chinese = inputField("Phrase en chinois", example.hanzi, value => { example.hanzi = value; },
      { lang: "zh-Hans", class: "hanzi", required: true, maxlength: 400, rows: 2, placeholder: "我坐火车。" }, "", true);
    const french = inputField("Traduction française", example.french, value => { example.french = value; },
      { required: true, maxlength: 600, rows: 2, placeholder: "Je prends le train." }, "", true);
    const pinyin = inputField("Pinyin de la phrase (facultatif)", example.pinyin, value => { example.pinyin = value; }, { maxlength: 400 });
    const finish = button("Terminer", () => {
      if (!chinese.control.reportValidity() || !french.control.reportValidity()) return;
      editor.expandedExamples.delete(example);
      renderExampleEditor(editor);
    }, "secondary small-button");
    return el("article", { class: "example-edit" }, el("div", { class: "between" }, el("h3", {}, `Phrase ${index + 1}`), el("div", { class: "inline" }, finish, remove)),
      el("div", { class: "example-fields" }, chinese.element, french.element, el("div", { class: "span-all" }, pinyin.element)), sourceText(example));
  });

  editor.examplesArea.replaceChildren(...rows);
  editor.addExample.disabled = examples.length >= 12;
  if (!rows.length) editor.examplesArea.append(el("p", { class: "small muted" }, "Ajoute une phrase ou choisis un exemple proposé."));
  const available = editor.exampleSuggestions.filter(example => !examples.some(existing => sameExample(existing, example)));
  if (available.length) {
    const list = el("div", { class: "stack suggestion-list" },
      el("div", {}, el("h3", {}, "Phrases proposées"), el("p", { class: "small muted" }, "Corpus Tatoeba · Vérifie que le mot a ici le sens que tu apprends.")),
      ...available.map(example => el("div", { class: "suggested-example" },
          el("div", {}, hanzi(example.hanzi), el("p", {}, example.french), sourceText(example)),
          button("Ajouter", () => { examples.push(structuredClone(example)); renderExampleEditor(editor); }, "secondary small-button", { disabled: examples.length >= 12 }),
        )),
    );
    const details = el("details", { class: "example-suggestions", open: editor.suggestionsOpen || !examples.length },
      el("summary", {}, `Autres phrases proposées (${available.length})`), list);
    details.addEventListener("toggle", () => { if (details.isConnected) editor.suggestionsOpen = details.open; });
    editor.examplesArea.append(details);
  } else if (editor.readings.length && !rows.length) {
    editor.examplesArea.append(el("p", { class: "notice" }, "Aucun exemple correspondant dans le corpus local. Tu peux compléter cette partie manuellement."));
  }
}

function renderSources() {
  const external = (text, href) => el("a", { href, target: "_blank", rel: "noreferrer" }, text);
  main.replaceChildren(pageHeader("Sources linguistiques", "Les ressources sont stockées sur ton serveur, disponibles même sans Internet."),
    el("div", { class: "sources" },
      el("section", { class: "panel" }, el("h2", {}, "Dictionnaire chinois – français"),
        el("p", {}, "CFDICT, par Chine Informations et ses contributeurs. Version du 14 décembre 2024. Les suggestions de définition et de pinyin proviennent de ce dictionnaire."),
        el("p", { class: "small muted" }, external("CFDICT", "https://chine.in/mandarin/dictionnaire/CFDICT/"), " · ", external("CC BY-SA 3.0", "https://creativecommons.org/licenses/by-sa/3.0/")),
        el("p", {}, "Les sens d’un caractère sont ceux relevés dans le dictionnaire. Leur interprétation dépend du mot et du contexte.")),
      el("section", { class: "panel" }, el("h2", {}, "Exemples de phrases"),
        el("p", {}, "Corpus Tatoeba diffusé par OPUS, version v2026-07-08. Les phrases courtes en mandarin et leurs traductions françaises sont proposées lorsque le texte contient le mot recherché. Les auteurs et les liens vers les phrases figurent sur chaque exemple."),
        el("p", {}, "La sélection écarte les caractères relevés comme exclusivement traditionnels dans CFDICT et certaines phrases signalées pour correction. Les exemples restent à vérifier selon le sens choisi."),
        el("p", { class: "small muted" }, external("Tatoeba", "https://tatoeba.org/fr/"), " · ", external("OPUS / Tatoeba", "https://opus.nlpl.eu/datasets/Tatoeba"), " · ", external("CC BY 2.0 FR", "https://creativecommons.org/licenses/by/2.0/fr/"))),
      el("section", { class: "panel" }, el("h2", {}, "Captures HelloChinese"),
        el("p", {}, "Les mots et points de grammaire importés sont transcrits par OpenAI à partir de tes captures, puis vérifiés par toi. La provenance et l’intitulé original des points grammaticaux figurent dans les notes. CFDICT et Tatoeba fournissent les suggestions complémentaires.")),
      el("section", { class: "panel" }, el("h2", {}, "Caractères à l’écran"),
        el("p", {}, "La police Noto Sans SC est fournie localement pour afficher les sinogrammes et le pinyin sur tous tes appareils."),
        el("p", { class: "small muted" }, external("Noto Sans SC", "https://fontsource.org/fonts/noto-sans-sc"), " · ", el("a", { href: "/assets/fonts/LICENSE", target: "_blank", rel: "noreferrer" }, "SIL Open Font License 1.1"))),
    ),
  );
}

window.addEventListener("hashchange", renderRoute);
for (const link of document.querySelectorAll(".sidebar a")) {
  link.addEventListener("click", event => {
    if (link.hash === location.hash) {
      event.preventDefault();
      renderRoute();
    }
  });
}
document.querySelector(".skip-link").addEventListener("click", event => { event.preventDefault(); main.focus(); });
renderRoute();
