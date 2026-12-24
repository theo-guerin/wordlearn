export function el(tag, attrs = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on") && typeof value === "function") {
      element.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      element.setAttribute(key, value === true ? "" : String(value));
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child !== undefined && child !== null && child !== false) {
      element.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
  }
  return element;
}

export function button(text, onClick, variant = "primary", attrs = {}) {
  return el("button", { type: "button", class: `button ${variant}`, onClick, ...attrs }, text);
}

export function linkButton(text, href, variant = "secondary") {
  return el("a", { class: `button ${variant}`, href }, text);
}

export function pageHeader(title, description = "", actions = []) {
  return el("header", { class: "page-header" },
    el("div", {}, el("h1", {}, title), description && el("p", {}, description)),
    actions.length > 0 && el("div", { class: "header-actions" }, actions),
  );
}

export function sectionHeading(title, description = "", actions = []) {
  return el("div", { class: "section-heading" },
    el("div", {}, el("h2", {}, title), description && el("p", {}, description)),
    actions.length > 0 && el("div", { class: "inline" }, actions),
  );
}

export function inputField(label, value, onInput, attrs = {}, hint = "", multiline = false) {
  const control = el(multiline ? "textarea" : "input", attrs);
  control.value = value;
  control.addEventListener("input", () => onInput(control.value));
  return {
    control,
    element: el("label", { class: "field" },
      el("span", { class: "field-label" }, label),
      control,
      hint && el("span", { class: "field-hint" }, hint),
    ),
  };
}

export function selectField(label, options, value, onChange = () => {}) {
  const control = el("select", {}, options.map(option => {
    const [optionValue, text] = typeof option === "string" ? [option, option] : option;
    return el("option", { value: optionValue }, text);
  }));
  control.value = value;
  control.addEventListener("change", () => onChange(control.value));
  return {
    control,
    element: el("label", { class: "field" }, el("span", { class: "field-label" }, label), control),
  };
}

export function hanzi(text, className = "") {
  return el("span", { lang: "zh-Hans", class: `hanzi ${className}`.trim() }, text);
}

export function errorNotice(text) {
  return el("p", { class: "error", role: "alert" }, text);
}

export class RequestError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function api(path, options = {}) {
  let response;
  const headers = new Headers(options.headers);
  const rawBody = options.body instanceof Blob;
  if (options.body !== undefined && !rawBody) headers.set("Content-Type", "application/json");
  try {
    response = await fetch(path, {
      ...options,
      cache: "no-store",
      headers,
      body: rawBody ? options.body : JSON.stringify(options.body),
    });
  } catch {
    throw new RequestError("Le serveur est inaccessible. Vérifie ta connexion au réseau local.", 0);
  }
  if (!response.ok) {
    let message = `La demande a échoué (${response.status}).`;
    try { message = (await response.json()).error || message; } catch { /* The server may return a plain error. */ }
    throw new RequestError(message, response.status);
  }
  return response.status === 204 ? null : response.json();
}

export function fold(value) {
  return String(value).normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr");
}

export function hanCharacters(value) {
  return Array.from(value).filter(character => /[\u3007\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{2ffff}\u{30000}-\u{323af}]/u.test(character));
}

export function isDue(card) {
  return card.due_at <= Date.now() / 1000;
}

export function dueLabel(card) {
  const now = new Date();
  const due = new Date(card.due_at * 1000);
  const minutes = Math.ceil((due - now) / 60000);
  if (minutes <= 0) return "À réviser";
  if (minutes < 60) return `Dans ${minutes} min`;
  if (due.toDateString() === now.toDateString()) {
    return `À ${new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(due)}`;
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (due.toDateString() === tomorrow.toDateString()) return "Demain";
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: due.getFullYear() === now.getFullYear() ? undefined : "numeric" }).format(due);
}

export function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const random = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[random]] = [copy[random], copy[index]];
  }
  return copy;
}

let toastTimeout;
export function toast(message) {
  const element = document.getElementById("toast");
  element.textContent = message;
  element.hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { element.hidden = true; }, 3400);
}
