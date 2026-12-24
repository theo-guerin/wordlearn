import { api, button, el, errorNotice, hanCharacters, inputField, linkButton, pageHeader, sectionHeading, selectField, toast } from "./ui.js";

const usd = new Intl.NumberFormat("fr-FR", {
  style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4,
});

function dollars(microusd) {
  return usd.format(microusd / 1_000_000);
}

function wordKey(word) {
  return JSON.stringify([word.hanzi.trim(), word.pinyin.trim(), word.meaning.trim()]);
}

function complete(word) {
  const hanzi = word.hanzi.trim();
  const pinyin = word.pinyin.trim();
  const meaning = word.meaning.trim();
  return hanCharacters(hanzi).length > 0 && Array.from(hanzi).length <= 48 &&
    pinyin.length > 0 && Array.from(pinyin).length <= 180 &&
    meaning.length > 0 && Array.from(meaning).length <= 2000 &&
    (word.kind !== "grammar" || (word.grammar_heading.trim().length > 0 && Array.from(word.grammar_heading).length <= 2000));
}

export function renderHelloChinese(main, settings, cards) {
  const page = el("div", { class: "import-page" });
  main.replaceChildren(el("a", { class: "back-link", href: "#ajouter" }, "← Retour à Ajouter"),
    pageHeader("Importer depuis HelloChinese", "Ajoute les mots et points de grammaire que tu as déjà appris à partir de tes captures d’écran."), page);

  if (!settings.configured) {
    page.append(el("section", { class: "panel import-upload" },
      el("h2", {}, "Analyse indisponible"),
      el("p", {}, "Renseigne la variable d’environnement OPENAI_API_KEY sur le serveur Wordlearn pour activer l’import par capture.")));
    return () => {};
  }

  const known = new Set(cards.map(wordKey));
  const rows = [];
  const objectUrls = [];
  let busy = false;
  const budget = el("p", { class: "small muted", role: "status" });
  const captureHelp = {
    vocabulary: "Dans HelloChinese, ouvre la liste des mots appris ou les fiches à importer. Affiche le chinois, le pinyin et la traduction avant de prendre tes captures.",
    grammar: "Dans HelloChinese, ouvre la liste des points de grammaire appris. Capture les intitulés avec le caractère ou la construction et le pinyin visibles.",
  };
  const instructions = el("p", {}, captureHelp.vocabulary);
  const kindField = selectField("Contenu des captures", [["vocabulary", "Mots"], ["grammar", "Grammaire"]], "vocabulary", value => {
    instructions.textContent = captureHelp[value];
  });
  const fileInput = el("input", { type: "file", multiple: true, accept: "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" });
  const analyzeButton = button("Analyser les captures", analyzeFiles, "primary", { disabled: true });
  const analyzeProgress = el("p", { class: "small muted", role: "status" });
  const upload = el("section", { class: "panel import-upload" },
    el("h2", {}, "Captures d’écran"),
    kindField.element, instructions,
    el("label", { class: "field" }, el("span", { class: "field-label" }, "Sélectionne tes captures"), fileInput,
      el("span", { class: "field-hint" }, "PNG, JPEG ou WebP · jusqu’à 12 Mio par capture. Les captures choisies sont transmises à OpenAI pour la transcription.")),
    el("div", { class: "between" }, analyzeButton, budget), analyzeProgress);

  const groups = el("div", { class: "import-groups" });
  const summary = el("span", { class: "small muted", "aria-live": "polite" });
  const selectAll = button("Tout cocher", () => changeSelection(true), "ghost small-button");
  const clearAll = button("Tout décocher", () => changeSelection(false), "ghost small-button");
  const includeExamples = el("input", { type: "checkbox", checked: true });
  const examplesOption = el("label", { class: "import-check" }, includeExamples, "Ajouter jusqu’à 3 exemples Tatoeba par fiche de vocabulaire, à vérifier selon le sens");
  const grammarExampleHint = el("p", { class: "field-hint", hidden: true }, "Pour les points de grammaire, choisis les exemples qui illustrent précisément la construction dans l’éditeur de fiche.");
  const enrichment = el("div", { class: "panel import-options", hidden: true },
    el("p", { class: "small muted" }, "La décomposition provient de CFDICT. Les champs extraits manquants, incertains ou dont la lecture diffère du dictionnaire sont signalés pour vérification."),
    examplesOption, grammarExampleHint);
  const review = el("section", { class: "import-review", hidden: true },
    sectionHeading("Vérifier les fiches", "Corrige les champs extraits si nécessaire, puis coche les fiches à ajouter.", [selectAll, clearAll]), enrichment, groups);

  const importButton = button("Importer les fiches", saveSelected, "primary", { disabled: true });
  const saveMessage = el("div", { "aria-live": "polite" });
  const actions = el("section", { class: "panel import-actions", hidden: true },
    saveMessage,
    el("div", { class: "between" }, summary, el("div", { class: "inline" }, linkButton("Ma collection", "#collection"), importButton)));
  page.append(upload, review, actions);

  fileInput.addEventListener("change", refreshSelection);
  updateBudget(settings);
  refreshSelection();

  function updateBudget(status) {
    settings = status;
    budget.textContent = `Dépenses estimées ${dollars(status.spent_microusd)} / ${dollars(status.budget_microusd)} · ${status.model}`;
  }

  function captureGroup(file) {
    const status = el("div", { class: "small muted", role: "status" }, "Analyse en cours…");
    const url = URL.createObjectURL(file);
    objectUrls.push(url);
    const picture = el("img", { alt: `Capture ${file.name}` });
    const preview = el("details", { class: "capture-preview" }, el("summary", {}, "Voir la capture originale"), picture);
    preview.addEventListener("toggle", () => {
      if (preview.open) picture.src = url;
      else picture.removeAttribute("src");
    });
    const wordList = el("div", { class: "import-word-list" });
    groups.append(el("section", { class: "panel import-capture" },
      el("div", { class: "between" }, el("h3", {}, file.name), status), preview, wordList));
    review.hidden = false;
    return { status, wordList };
  }

  function addWord(word, group) {
    const grammar = word.kind === "grammar";
    const draft = { hanzi: word.hanzi, pinyin: word.pinyin, meaning: word.meaning,
      kind: grammar ? "grammar" : "vocabulary", grammar_heading: word.grammar_heading || "" };
    const selected = el("input", { type: "checkbox", checked: !word.needs_review });
    const badge = el("span", { class: "badge incomplete" });
    const hanzi = inputField("Chinois", draft.hanzi, value => { draft.hanzi = value; refreshSelection(); },
      { class: "hanzi", lang: "zh-Hans", maxlength: 48, autocomplete: "off" });
    const pinyin = inputField("Pinyin", draft.pinyin, value => { draft.pinyin = value; refreshSelection(); },
      { maxlength: 180, autocomplete: "off" });
    const meaning = inputField(grammar ? "Rôle grammatical" : "Sens affiché", draft.meaning, value => { draft.meaning = value; refreshSelection(); },
      { maxlength: 2000, rows: 2 }, grammar ? "L’indice en français doit permettre de retrouver la construction." : "", true);
    meaning.element.classList.add("import-meaning");
    const controls = [hanzi.control, pinyin.control, meaning.control];
    const fields = [hanzi.element, pinyin.element, meaning.element];
    if (grammar) {
      const heading = inputField("Intitulé original HelloChinese", draft.grammar_heading, value => { draft.grammar_heading = value; refreshSelection(); },
        { maxlength: 2000, rows: 2 }, "Conservé dans les notes de la fiche.", true);
      heading.element.classList.add("span-all");
      controls.push(heading.control);
      fields.push(heading.element);
    }
    selected.addEventListener("change", refreshSelection);
    rows.push({ draft, selected, badge, controls, needsReview: word.needs_review, done: false });
    group.wordList.append(el("article", { class: "import-word" },
      el("div", { class: "between" }, el("label", { class: "import-check" }, selected, "Importer cette fiche"),
        el("div", { class: "inline" }, grammar && el("span", { class: "badge" }, "Grammaire"), badge)),
      el("div", { class: "import-word-fields" }, fields)));
  }

  function refreshSelection() {
    const seen = new Set(known);
    let selectedCount = 0;
    let available = 0;
    for (const row of rows) {
      const valid = complete(row.draft);
      const key = wordKey(row.draft);
      const duplicate = valid && seen.has(key);
      if (valid) seen.add(key);
      const unavailable = row.done || duplicate || !valid;
      if (unavailable) row.selected.checked = false;
      row.selected.disabled = busy || unavailable;
      for (const control of row.controls) control.disabled = busy || row.done;
      let label = "";
      if (row.done || known.has(key)) label = "Dans ta collection";
      else if (duplicate) label = "Doublon";
      else if (!valid) label = "À compléter";
      else if (row.needsReview) label = "À vérifier";
      row.badge.textContent = label;
      row.badge.className = `badge ${row.done || known.has(key) ? "due" : duplicate ? "waiting" : "incomplete"}`;
      row.badge.hidden = !label;
      if (!unavailable) available++;
      if (row.selected.checked) selectedCount++;
    }
    summary.textContent = `${selectedCount} fiche${selectedCount === 1 ? "" : "s"} sélectionnée${selectedCount === 1 ? "" : "s"}`;
    fileInput.disabled = busy;
    kindField.control.disabled = busy;
    analyzeButton.disabled = busy || fileInput.files.length === 0;
    selectAll.disabled = busy || available === 0;
    clearAll.disabled = busy || selectedCount === 0;
    importButton.disabled = busy || selectedCount === 0;
    importButton.textContent = selectedCount ? `Importer (${selectedCount})` : "Importer les fiches";
    includeExamples.disabled = busy;
    examplesOption.hidden = !rows.some(row => row.draft.kind === "vocabulary");
    grammarExampleHint.hidden = !rows.some(row => row.draft.kind === "grammar");
    actions.hidden = rows.length === 0;
    enrichment.hidden = rows.length === 0;
  }

  function changeSelection(checked) {
    for (const row of rows) {
      if (!row.selected.disabled) row.selected.checked = checked;
    }
    refreshSelection();
  }

  async function analyzeFiles() {
    if (busy) return;
    const files = Array.from(fileInput.files);
    if (!files.length) return;
    const kind = kindField.control.value;
    busy = true;
    refreshSelection();
    let interrupted = false;
    let processed = 0;
    try {
      for (const file of files) {
        if (!page.isConnected) return;
        analyzeProgress.textContent = `Analyse de la capture ${processed + 1} sur ${files.length}…`;
        const group = captureGroup(file);
        if (file.size > settings.max_image_bytes) {
          group.status.replaceChildren(errorNotice("Cette capture dépasse 12 Mio."));
          processed++;
          continue;
        }
        try {
          const result = await api(`/api/hellochinese/analyze?${new URLSearchParams({ kind })}`, {
            method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file,
          });
          if (!page.isConnected) return;
          updateBudget(result.status);
          for (const word of result.words) addWord(word, group);
          const count = result.words.length;
          const cost = result.cached ? "analyse déjà enregistrée" : dollars(result.cost_microusd);
          group.status.textContent = `${count} fiche${count === 1 ? "" : "s"} détectée${count === 1 ? "" : "s"} · ${cost}`;
          if (!count) group.wordList.append(el("p", { class: "small muted" }, kind === "grammar" ?
            "Aucun point de grammaire détecté. Vérifie que les intitulés sont visibles sur la capture." : "Aucun mot détecté. Vérifie que le vocabulaire est visible sur la capture."));
          refreshSelection();
        } catch (error) {
          if (!page.isConnected) return;
          group.status.replaceChildren(errorNotice(error.message));
          if (error.status === 402 || error.status === 429 || error.status === 0 || error.status >= 500) {
            interrupted = true;
            break;
          }
        }
        processed++;
      }
      if (!interrupted) fileInput.value = "";
      analyzeProgress.textContent = interrupted ? "Analyse interrompue. La sélection est disponible pour réessayer." : "Analyse terminée. Vérifie les fiches détectées.";
    } finally {
      if (page.isConnected) {
        try {
          const status = await api("/api/hellochinese/status");
          if (page.isConnected) updateBudget(status);
        } catch { /* A failed request may leave a reserved estimated charge. */ }
        busy = false;
        refreshSelection();
      }
    }
  }

  async function saveSelected() {
    if (busy) return;
    const selected = rows.filter(row => row.selected.checked && !row.selected.disabled);
    if (!selected.length) return;
    saveMessage.replaceChildren();
    busy = true;
    refreshSelection();
    let added = 0;
    let duplicates = 0;
    const message = () => `${added} fiche${added === 1 ? "" : "s"} ajoutée${added === 1 ? "" : "s"}${duplicates ? ` · ${duplicates} doublon${duplicates === 1 ? "" : "s"} ignoré${duplicates === 1 ? "" : "s"}` : ""}.`;
    try {
      for (let offset = 0; offset < selected.length; offset += settings.max_words_per_import) {
        if (!page.isConnected) return;
        const batch = selected.slice(offset, offset + settings.max_words_per_import);
        const result = await api("/api/hellochinese/import", { method: "POST", body: {
          words: batch.map(row => row.draft), include_examples: includeExamples.checked,
        } });
        if (!page.isConnected) return;
        added += result.added;
        duplicates += result.duplicates;
        for (const row of batch) {
          row.done = true;
          known.add(wordKey(row.draft));
        }
        refreshSelection();
      }
      saveMessage.append(el("p", { class: "muted small" }, message()));
      toast(message());
    } catch (error) {
      if (page.isConnected) {
        saveMessage.replaceChildren();
        if (added > 0 || duplicates > 0) saveMessage.append(el("p", { class: "small muted" }, message()));
        saveMessage.append(errorNotice(error.message));
      }
    } finally {
      busy = false;
      if (page.isConnected) refreshSelection();
    }
  }

  return () => { for (const url of objectUrls) URL.revokeObjectURL(url); };
}
