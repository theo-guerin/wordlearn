import { api, button, el, errorNotice, fold, hanCharacters, hanzi, isDue, linkButton, pageHeader, selectField, shuffle } from "./ui.js";

const MAX_FLASHCARDS = 20;
const MAX_QUESTIONS = 15;

const PROMPTS = [
  ["hanzi", "Caractères chinois"],
  ["pinyin", "Pinyin"],
  ["meaning", "Traduction française"],
];

const QUIZ_MODES = [
  ["meaning", "Chinois → français"],
  ["hanzi", "Français → chinois"],
  ["pinyin", "Chinois → pinyin"],
];

export function renderGames(main, cards, onReturn) {
  const dueCards = cards.filter(isDue);
  const header = pageHeader("Réviser", "Entraîne-toi avec les mots de ta collection.");
  if (!cards.length) {
    main.replaceChildren(header, el("section", { class: "panel empty-notice" },
      el("h2", {}, "Ta collection est vide"),
      el("p", {}, "Ajoute quelques mots pour commencer les exercices."),
      linkButton("Ajouter un mot", "#ajouter", "primary"),
    ));
    return;
  }

  const prompt = selectField("Face de la carte", PROMPTS, "hanzi");
  const deck = selectField("Fiches à étudier", [
    ["due", `À réviser (${dueCards.length})`],
    ["all", `Toute la collection (${cards.length})`],
  ], dueCards.length ? "due" : "all");
  const startFlash = button("Commencer", () => {
    const selected = deck.control.value === "due"
      ? [...cards.filter(isDue)].sort((a, b) => a.due_at - b.due_at)
      : shuffle(cards);
    if (!selected.length) {
      onReturn();
      return;
    }
    renderFlash(main, { cards: selected.slice(0, MAX_FLASHCARDS), index: 0, remembered: 0, skipped: 0, prompt: prompt.control.value }, onReturn);
  });
  const updateFlashButton = () => { startFlash.disabled = deck.control.value === "due" && !cards.some(isDue); };
  deck.control.addEventListener("change", updateFlashButton);
  updateFlashButton();

  const quizMode = selectField("Exercice", QUIZ_MODES, "meaning");
  const quizHint = el("p", { class: "small muted" });
  const startQuiz = button("Commencer", () => {
    const questions = quizQuestions(cards, quizMode.control.value);
    if (questions.length) renderQuiz(main, { questions, index: 0, correct: 0, mode: quizMode.control.value }, onReturn);
  });
  const updateQuizButton = () => {
    const possible = quizQuestions(cards, quizMode.control.value).length > 0;
    startQuiz.disabled = !possible;
    quizHint.textContent = possible ? "Jusqu’à quatre réponses au choix." : "Ajoute au moins deux mots aux réponses différentes.";
  };
  quizMode.control.addEventListener("change", updateQuizButton);
  updateQuizButton();

  const assemblyCards = cards.filter(canAssemble);
  const startAssembly = button("Commencer", () => {
    const selected = shuffle(assemblyCards).slice(0, MAX_QUESTIONS);
    renderAssembly(main, { cards: selected, index: 0, correct: 0 }, onReturn);
  }, "primary", { disabled: assemblyCards.length === 0 });

  const dueText = dueCards.length === 0 ? "Tu es à jour dans tes révisions planifiées." :
    `${dueCards.length} ${dueCards.length === 1 ? "fiche t’attend" : "fiches t’attendent"} aujourd’hui.`;
  main.replaceChildren(header,
    el("section", { class: "panel between" },
      el("div", {}, el("h2", {}, dueCards.length ? "À réviser maintenant" : "Révisions à jour"), el("p", { class: "muted" }, dueText)),
      el("span", { class: "badge due" }, `${dueCards.length} à réviser`),
    ),
    el("section", { class: "section game-grid", "aria-label": "Exercices" },
      gameCard("记", "Cartes mémoire", "Retrouve le sens ou le mot de mémoire. Tes réponses déterminent la date de ta prochaine révision.",
        [prompt.element, deck.element, startFlash]),
      gameCard("选", "Choix multiple", "Associe le bon sens, le bon mot ou la bonne prononciation.",
        [quizMode.element, quizHint, startQuiz]),
      gameCard("字", "Recomposer le mot", "Replace dans le bon ordre les caractères qui forment le mot.",
        [el("p", { class: "small muted" }, assemblyCards.length ? `${assemblyCards.length} ${assemblyCards.length === 1 ? "mot disponible" : "mots disponibles"} dans ta collection.` : "Ajoute un mot composé de plusieurs caractères différents."), startAssembly]),
    ),
  );
}

function gameCard(symbol, title, description, controls) {
  return el("article", { class: "game-card" },
    hanzi(symbol, "game-symbol"), el("h2", {}, title), el("p", {}, description),
    el("div", { class: "game-controls" }, controls),
  );
}

function sessionLayout(main, title, index, total, onReturn) {
  const root = el("div", { class: "session" },
    el("div", { class: "between" }, el("h1", {}, title), button("Quitter", onReturn, "ghost")),
    el("div", { class: "session-bar" },
      el("div", { class: "between session-label" }, el("span", {}, `Question ${index + 1} sur ${total}`)),
      el("div", { class: "progress-track", role: "progressbar", "aria-valuenow": index, "aria-valuemin": 0, "aria-valuemax": total, "aria-label": "Progression" },
        el("div", { class: "progress-fill", style: `width: ${index / total * 100}%` })),
    ),
  );
  main.replaceChildren(root);
  window.scrollTo(0, 0);
  return root;
}

function studyBreakdown(card) {
  return el("div", { class: "study-breakdown" }, card.breakdown.map(character =>
    el("div", {}, hanzi(character.hanzi), el("span", { class: "pinyin" }, character.pinyin || "—"),
      el("span", {}, character.meaning || "Sens à compléter"))));
}

function renderFlash(main, session, onReturn) {
  if (session.index >= session.cards.length) {
    const completed = session.cards.length - session.skipped;
    const forgotten = completed - session.remembered;
    const description = `${session.remembered} ${session.remembered === 1 ? "fiche retenue" : "fiches retenues"}. ${forgotten ? `${forgotten} à revoir dans 10 minutes.` : "Tes prochaines révisions sont planifiées."}${session.skipped ? ` ${session.skipped} fiches passées.` : ""}`;
    renderResult(main, "Révision terminée", session.remembered, completed, description, onReturn);
    return;
  }

  const card = session.cards[session.index];
  const root = sessionLayout(main, "Cartes mémoire", session.index, session.cards.length, onReturn);
  const promptLabel = session.prompt === "hanzi" ? "Trouve le sens et la prononciation" : session.prompt === "pinyin" ? "Retrouve le sens et les caractères" : "Retrouve les caractères et le pinyin";
  const prompt = session.prompt === "hanzi" ? hanzi(card.hanzi, "study-prompt") : el("div", { class: `study-prompt ${session.prompt === "pinyin" ? "pinyin" : ""}` }, card[session.prompt]);
  const answer = el("div", { class: "answer", hidden: true },
    session.prompt !== "hanzi" && hanzi(card.hanzi),
    session.prompt !== "pinyin" && el("div", { class: "pinyin" }, card.pinyin),
    session.prompt !== "meaning" && el("div", { class: "translation" }, card.meaning),
    studyBreakdown(card),
    card.examples[0] && el("div", { class: "small muted" }, hanzi(card.examples[0].hanzi), " · ", card.examples[0].french),
  );
  const panel = el("div", { class: "study-card" }, el("div", { class: "prompt-label" }, promptLabel), prompt, answer);
  const errorArea = el("div", { class: "stack", hidden: true });
  const actions = el("div", { class: "session-actions" });
  const reveal = button("Voir la réponse", () => {
    answer.hidden = false;
    reveal.hidden = true;
    forgot.hidden = false;
    know.hidden = false;
    hint.hidden = false;
    forgot.focus();
  });
  const forgot = button("J’ai oublié", () => grade(false), "danger-fill", { hidden: true });
  const know = button("Mémorisé", () => grade(true), "primary", { hidden: true });
  const hint = el("p", { class: "grade-hint", hidden: true }, "Évalue ce dont tu te souvenais avant de retourner la carte.");
  actions.append(reveal, forgot, know);
  root.append(panel, actions, hint, errorArea);

  let pending = false;
  async function grade(remembered) {
    if (pending) return;
    pending = true;
    forgot.disabled = true;
    know.disabled = true;
    errorArea.hidden = true;
    try {
      await api(`/api/cards/${card.id}/review`, { method: "POST", body: { remembered, expected_reviews: card.reviews } });
      if (!root.isConnected) return;
      if (remembered) session.remembered++;
      session.index++;
      renderFlash(main, session, onReturn);
    } catch (error) {
      if (!root.isConnected) return;
      errorArea.hidden = false;
      errorArea.replaceChildren(errorNotice(error.message));
      if (error.status === 409 || error.status === 404) {
        errorArea.append(button("Passer cette fiche", () => {
          session.skipped++;
          session.index++;
          renderFlash(main, session, onReturn);
        }, "secondary"));
      } else {
        forgot.disabled = false;
        know.disabled = false;
      }
    } finally {
      pending = false;
    }
  }
}

function answerKey(value, mode) {
  const normalized = mode === "pinyin" ? value.normalize("NFC").toLowerCase() : fold(value);
  return normalized.replace(/\s+/g, " ").trim();
}

function quizQuestions(cards, mode) {
  const promptField = mode === "hanzi" ? "meaning" : "hanzi";
  const questions = [];
  for (const card of shuffle(cards)) {
    const correct = card[mode];
    const used = new Set([answerKey(correct, mode)]);
    const distractors = [];
    for (const other of shuffle(cards)) {
      if (other.hanzi === card.hanzi || answerKey(other[promptField]) === answerKey(card[promptField])) continue;
      const key = answerKey(other[mode], mode);
      if (used.has(key)) continue;
      used.add(key);
      distractors.push(other[mode]);
      if (distractors.length === 3) break;
    }
    if (distractors.length) questions.push({ card, prompt: card[promptField], correct, options: shuffle([correct, ...distractors]) });
    if (questions.length === MAX_QUESTIONS) break;
  }
  return questions;
}

function renderQuiz(main, session, onReturn) {
  if (session.index >= session.questions.length) {
    renderResult(main, "Quiz terminé", session.correct, session.questions.length, "Tu peux rejouer avec les mots de ta collection.", onReturn);
    return;
  }
  const question = session.questions[session.index];
  const root = sessionLayout(main, "Choix multiple", session.index, session.questions.length, onReturn);
  const title = session.mode === "hanzi" ? "Quel mot correspond à ce sens ?" : session.mode === "pinyin" ? "Quelle est sa prononciation ?" : "Quel est le sens de ce mot ?";
  const prompt = session.mode === "hanzi" ? el("div", { class: "study-prompt" }, question.prompt) : hanzi(question.prompt, "study-prompt");
  const options = el("div", { class: "quiz-options" });
  const feedback = el("div", { class: "answer", hidden: true, role: "status" });
  const panel = el("div", { class: "study-card" }, el("div", { class: "prompt-label" }, title), prompt,
    session.mode === "pinyin" && el("p", { class: "muted" }, question.card.meaning), options, feedback);
  const next = button(session.index + 1 === session.questions.length ? "Voir le résultat" : "Question suivante", () => {
    session.index++;
    renderQuiz(main, session, onReturn);
  }, "primary", { hidden: true });

  let answered = false;
  const optionButtons = question.options.map(option => el("button", {
    class: `quiz-option${session.mode === "hanzi" ? " hanzi" : ""}`,
    type: "button",
    lang: session.mode === "hanzi" ? "zh-Hans" : undefined,
    onClick: () => {
      if (answered) return;
      answered = true;
      const correct = option === question.correct;
      if (correct) session.correct++;
      for (const [index, control] of optionButtons.entries()) {
        control.disabled = true;
        if (question.options[index] === question.correct) control.classList.add("correct");
        else if (question.options[index] === option) control.classList.add("incorrect");
      }
      feedback.hidden = false;
      feedback.append(el("p", { class: `feedback${correct ? "" : " wrong"}` }, correct ? "Bonne réponse !" : "Voici la bonne réponse"),
        hanzi(question.card.hanzi), el("p", { class: "pinyin" }, question.card.pinyin), el("p", {}, question.card.meaning));
      next.hidden = false;
      next.focus();
    },
  }, option));
  options.append(...optionButtons);
  root.append(panel, el("div", { class: "session-actions" }, next));
}

function canAssemble(card) {
  const characters = hanCharacters(card.hanzi);
  return characters.length === Array.from(card.hanzi).length && new Set(characters).size > 1;
}

function scrambledPieces(word) {
  const pieces = shuffle(Array.from(word));
  if (pieces.join("") === word) {
    const different = pieces.findIndex(piece => piece !== pieces[0]);
    [pieces[0], pieces[different]] = [pieces[different], pieces[0]];
  }
  return pieces;
}

function renderAssembly(main, session, onReturn) {
  if (session.index >= session.cards.length) {
    renderResult(main, "Exercice terminé", session.correct, session.cards.length, "Tu viens de travailler l’ordre des caractères de tes mots.", onReturn);
    return;
  }
  const card = session.cards[session.index];
  const pieces = scrambledPieces(card.hanzi);
  const selected = [];
  let answered = false;
  const root = sessionLayout(main, "Recomposer le mot", session.index, session.cards.length, onReturn);
  const slots = el("div", { class: "character-slots", "aria-label": "Caractères choisis" });
  const bank = el("div", { class: "character-bank", "aria-label": "Caractères disponibles" });
  const feedback = el("div", { class: "answer", hidden: true, role: "status" });
  const check = button("Vérifier", () => {
    if (answered || selected.length !== pieces.length) return;
    answered = true;
    const correct = selected.map(index => pieces[index]).join("") === card.hanzi;
    if (correct) session.correct++;
    feedback.hidden = false;
    feedback.append(el("p", { class: `feedback${correct ? "" : " wrong"}` }, correct ? "Bien joué !" : "Voici le bon ordre"),
      hanzi(card.hanzi), studyBreakdown(card));
    check.hidden = true;
    clear.hidden = true;
    next.hidden = false;
    draw();
    next.focus();
  });
  const clear = button("Effacer", () => { selected.length = 0; draw(); }, "secondary");
  const next = button(session.index + 1 === session.cards.length ? "Voir le résultat" : "Mot suivant", () => {
    session.index++;
    renderAssembly(main, session, onReturn);
  }, "primary", { hidden: true });

  function draw() {
    slots.replaceChildren(...pieces.map((_, slot) => {
      const index = selected[slot];
      if (index === undefined) return el("span", { class: "character-slot", "aria-hidden": true });
      return el("button", { class: "character-slot", type: "button", lang: "zh-Hans", disabled: answered,
        "aria-label": `Retirer ${pieces[index]}`, onClick: () => { selected.splice(slot, 1); draw(); } }, pieces[index]);
    }));
    bank.replaceChildren(...pieces.map((piece, index) => el("button", {
      class: "character-choice", type: "button", lang: "zh-Hans", disabled: answered || selected.includes(index),
      onClick: () => { selected.push(index); draw(); },
    }, piece)));
    check.disabled = answered || selected.length !== pieces.length;
    clear.disabled = answered || selected.length === 0;
  }

  root.append(el("div", { class: "study-card" }, el("div", { class: "prompt-label" }, "Touche les caractères dans le bon ordre"),
    el("div", { class: "study-prompt" }, card.meaning), el("p", { class: "pinyin" }, card.pinyin), slots, bank, feedback),
    el("div", { class: "session-actions" }, clear, check, next));
  draw();
}

function renderResult(main, title, count, total, description, onReturn) {
  main.replaceChildren(el("div", { class: "session" },
    el("section", { class: "panel session-result" },
      el("div", { class: "result-count" }, `${count}/${total}`),
      el("h1", {}, title), el("p", {}, description),
      el("div", { class: "inline" }, linkButton("Ma collection", "#collection"), button("Autres exercices", onReturn)),
    ),
  ));
  window.scrollTo(0, 0);
}
