import test from "node:test";
import assert from "node:assert/strict";
import {
  ANSWER_RESPONSE_CONSTRAINT,
  LANGUAGE_MAP,
  QUESTIONS_RESPONSE_CONSTRAINT,
  buildAnswerCheckPrompt,
  buildQuestionsPrompt,
  checkTranslationAvailability,
  createTranslationCard,
  getLanguageName,
  isLanguageModelAvailable,
  isTranslatorAvailable,
  parseAnswerResponse,
  parseQuestionsResponse,
  renderQuestionsList,
  runViewTransition,
} from "../js/learning.js";

function createMinimalDocument({ withViewTransition = false } = {}) {
  class FakeClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(str.split(/\s+/).filter(Boolean));
    }
    _toString() {
      return [...this._set].join(" ");
    }
    add(...names) {
      for (const n of names) this._set.add(n);
    }
    remove(...names) {
      for (const n of names) this._set.delete(n);
    }
    contains(name) {
      return this._set.has(name);
    }
  }

  class FakeNode {
    constructor(nodeType, text = "") {
      this.nodeType = nodeType;
      this.parentElement = null;
      this._text = text;
    }
    get textContent() {
      return this._text;
    }
    set textContent(v) {
      this._text = String(v);
    }
  }

  class FakeElement extends FakeNode {
    constructor(tagName) {
      super(1);
      this.tagName = tagName.toUpperCase();
      this.children = [];
      this.childNodes = [];
      this.style = {};
      this.listeners = new Map();
      this.disabled = false;
      this.value = "";
      this.type = "";
      this.placeholder = "";
      this.src = "";
      this.classList = new FakeClassList(this);
      this._innerHTML = "";
    }

    get className() {
      return this.classList._toString();
    }
    set className(val) {
      this.classList._syncFromString(String(val));
    }

    get innerHTML() {
      return this._innerHTML;
    }
    set innerHTML(val) {
      this._innerHTML = String(val);
      this.children = [];
      this.childNodes = [];
    }

    get textContent() {
      if (this.childNodes.length === 0) return this._text;
      return this.childNodes.map((c) => c.textContent).join("");
    }
    set textContent(val) {
      this._text = String(val);
      this.children = [];
      this.childNodes = [];
    }

    appendChild(child) {
      child.parentElement = this;
      this.childNodes.push(child);
      if (child.nodeType === 1) {
        this.children.push(child);
      }
      return child;
    }

    remove() {
      if (!this.parentElement) return;
      const p = this.parentElement;
      p.children = p.children.filter((c) => c !== this);
      p.childNodes = p.childNodes.filter((c) => c !== this);
      this.parentElement = null;
    }

    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    }

    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 && idx < this.parentElement.children.length - 1
        ? this.parentElement.children[idx + 1]
        : null;
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }

    async dispatchEvent(type, eventOverrides = {}) {
      const fns = this.listeners.get(type) || [];
      let defaultPrevented = false;
      let stopped = false;
      const event = {
        type,
        target: this,
        currentTarget: this,
        preventDefault() {
          defaultPrevented = true;
        },
        stopPropagation() {
          stopped = true;
        },
        ...eventOverrides,
      };
      for (const fn of fns) {
        await fn(event);
      }
      return { defaultPrevented, stopped };
    }

    querySelector(selector) {
      const match = (el) => {
        if (selector.startsWith(".")) {
          return el.classList.contains(selector.slice(1));
        }
        return el.tagName.toLowerCase() === selector.toLowerCase();
      };
      for (const child of this.children) {
        if (match(child)) return child;
        const found = child.querySelector(selector);
        if (found) return found;
      }
      return null;
    }
  }

  let viewTransitionCalls = 0;
  const doc = {
    createElement(tag) {
      return new FakeElement(tag);
    },
    createTextNode(text) {
      return new FakeNode(3, text);
    },
    get viewTransitionCalls() {
      return viewTransitionCalls;
    },
  };

  if (withViewTransition) {
    doc.startViewTransition = (cb) => {
      viewTransitionCalls++;
      const res = cb();
      return { finished: Promise.resolve(res).then(() => undefined) };
    };
  }

  return doc;
}

test("getLanguageName resolves known language codes including ja/jp and falls back", () => {
  assert.equal(getLanguageName("en"), "English");
  assert.equal(getLanguageName("fr"), "French");
  assert.equal(getLanguageName("ja"), "Japanese");
  assert.equal(getLanguageName("jp"), "Japanese");
  assert.equal(getLanguageName("cy"), "Welsh");
  assert.equal(getLanguageName("ko"), "ko");
  assert.equal(getLanguageName(""), "");
  assert.equal(LANGUAGE_MAP.ja, "Japanese");
});

test("isTranslatorAvailable handles current and legacy Chrome Translator API statuses", () => {
  for (const ok of [
    "available",
    "readilyAvailable",
    "downloadable",
    "downloadRequired",
    "downloading",
  ]) {
    assert.equal(isTranslatorAvailable(ok), true, `expected ${ok} to be supported`);
  }
  for (const bad of ["unavailable", "notSupported", "no", "", null, undefined]) {
    assert.equal(isTranslatorAvailable(bad), false, `expected ${bad} to be unsupported`);
  }
});

test("isLanguageModelAvailable handles Chrome Prompt API statuses", () => {
  assert.equal(isLanguageModelAvailable("available"), true);
  assert.equal(isLanguageModelAvailable("downloadable"), true);
  assert.equal(isLanguageModelAvailable("downloading"), true);
  assert.equal(isLanguageModelAvailable("unavailable"), false);
  assert.equal(isLanguageModelAvailable("no"), false);
  assert.equal(isLanguageModelAvailable(undefined), false);
});

test("prompt builders include proficiency, resolved language name, and structured fields", () => {
  const qPrompt = buildQuestionsPrompt({
    proficiency: "intermediate",
    sourceLanguage: "ja",
  });
  assert.match(qPrompt, /intermediate/);
  assert.match(qPrompt, /Japanese/);
  assert.match(qPrompt, /<description>/);

  const aPrompt = buildAnswerCheckPrompt({
    proficiency: "beginner",
    targetLanguage: "fr",
    questionTranslated: "Quelle couleur est le ciel ?",
    providedAnswer: "Bleu",
  });
  assert.match(aPrompt, /beginner learning French/);
  assert.match(aPrompt, /Question \(French\): Quelle couleur est le ciel \?/);
  assert.match(aPrompt, /Their answer in \(French\) is: Bleu/);
  assert.doesNotMatch(aPrompt, /They're answer/);

  assert.deepEqual(QUESTIONS_RESPONSE_CONSTRAINT.required, ["questions"]);
  assert.equal(ANSWER_RESPONSE_CONSTRAINT.properties.correct.type, "boolean");
});

test("parseQuestionsResponse trims, filters blanks, and handles malformed responses", () => {
  const parsed = parseQuestionsResponse(
    JSON.stringify({ questions: ["  What is this?  ", "", "   ", "Who is there?"] })
  );
  assert.deepEqual(parsed, ["What is this?", "Who is there?"]);

  assert.deepEqual(parseQuestionsResponse(JSON.stringify({ questions: ["  "] })), [
    "No questions could be generated.",
  ]);
  assert.deepEqual(parseQuestionsResponse(JSON.stringify({ questions: "nope" })), [
    "No questions could be generated.",
  ]);
  assert.throws(() => parseQuestionsResponse("not valid json"));
});

test("parseAnswerResponse validates boolean correctness and optional reason", () => {
  assert.deepEqual(
    parseAnswerResponse(JSON.stringify({ correct: true, reason: "Great job" })),
    { correct: true, reason: "Great job" }
  );
  assert.deepEqual(parseAnswerResponse(JSON.stringify({ correct: false })), {
    correct: false,
    reason: undefined,
  });
  assert.throws(() => parseAnswerResponse(JSON.stringify({ correct: "yes" })));
});

test("runViewTransition uses document.startViewTransition when present and falls back cleanly", async () => {
  const docWith = createMinimalDocument({ withViewTransition: true });
  let ranWith = false;
  const t1 = runViewTransition(docWith, () => {
    ranWith = true;
  });
  await t1.finished;
  assert.equal(ranWith, true);
  assert.equal(docWith.viewTransitionCalls, 1);

  const docWithout = createMinimalDocument({ withViewTransition: false });
  let ranWithout = false;
  const t2 = runViewTransition(docWithout, () => {
    ranWithout = true;
  });
  await t2.finished;
  assert.equal(ranWithout, true);
});

test("checkTranslationAvailability updates status element across API states", async () => {
  const doc = createMinimalDocument();
  const statusElement = doc.createElement("div");

  const missing = await checkTranslationAvailability({
    translatorApi: undefined,
    sourceLanguage: "en",
    targetLanguage: "fr",
    statusElement,
  });
  assert.equal(missing, false);
  assert.equal(statusElement.className, "unavailable");

  const ok = await checkTranslationAvailability({
    translatorApi: {
      async availability(opts) {
        assert.deepEqual(opts, { sourceLanguage: "en", targetLanguage: "ja" });
        return "downloadable";
      },
    },
    sourceLanguage: "en",
    targetLanguage: "ja",
    statusElement,
  });
  assert.equal(ok, true);
  assert.equal(statusElement.className, "available");
  assert.match(statusElement.textContent, /downloadable/);

  const unsupported = await checkTranslationAvailability({
    translatorApi: { async availability() { return "unavailable"; } },
    sourceLanguage: "en",
    targetLanguage: "cy",
    statusElement,
  });
  assert.equal(unsupported, false);
  assert.equal(statusElement.className, "unavailable");

  const errored = await checkTranslationAvailability({
    translatorApi: {
      async availability() {
        throw new Error("boom");
      },
    },
    sourceLanguage: "en",
    targetLanguage: "fr",
    statusElement,
  });
  assert.equal(errored, false);
  assert.equal(statusElement.className, "unavailable");
  assert.equal(statusElement.textContent, "Error checking compatibility.");
});

test("createTranslationCard avoids HTML injection, handles last card without crashing, and updates state", async () => {
  const doc = createMinimalDocument({ withViewTransition: true });
  const container = doc.createElement("section");

  let receivedArgs = null;
  const card1 = createTranslationCard({
    doc,
    inputText: "<script>alert('orig')</script>",
    translation: "<img src=x onerror=alert(1)>",
    idx: 0,
    onCheckAnswer: async (...args) => {
      receivedArgs = args;
      return { correct: false, reason: "Try 'un chat'" };
    },
  });

  let scrolledToCard2 = false;
  const card2 = createTranslationCard({
    doc,
    inputText: "Second question",
    translation: "Deuxième question",
    idx: 1,
    onCheckAnswer: async () => ({ correct: true }),
  });
  card2.scrollIntoView = () => {
    scrolledToCard2 = true;
  };

  container.appendChild(card1);
  container.appendChild(card2);

  // Verify textContent is used instead of raw HTML parsing
  assert.equal(
    card1.querySelector(".question-text").textContent,
    "<img src=x onerror=alert(1)>"
  );
  assert.equal(card1.querySelector("script"), null);

  // Submit card 1 (incorrect answer) -> should set incorrect, show reason, scroll to card 2
  const form1 = card1.querySelector("form");
  const input1 = card1.querySelector(".answer-input");
  const button1 = card1.querySelector(".check-answer-button");
  input1.value = "un chien";

  await form1.dispatchEvent("submit");
  assert.deepEqual(receivedArgs, [
    "<script>alert('orig')</script>",
    "<img src=x onerror=alert(1)>",
    "un chien",
  ]);
  assert.equal(button1.disabled, true);
  assert.equal(card1.querySelector(".answer").classList.contains("incorrect"), true);
  assert.equal(card1.querySelector(".reason").textContent, "Try 'un chat'");
  assert.equal(scrolledToCard2, true);

  // Submit last card (card 2, no nextElementSibling) -> must NOT throw!
  const form2 = card2.querySelector("form");
  await assert.doesNotReject(() => form2.dispatchEvent("submit"));
  assert.equal(card2.querySelector(".answer").classList.contains("correct"), true);
});

test("createTranslationCard re-enables submit button if checkAnswer throws", async () => {
  const doc = createMinimalDocument();
  const card = createTranslationCard({
    doc,
    inputText: "Q",
    translation: "Q-fr",
    idx: 0,
    onCheckAnswer: async () => {
      throw new Error("model busy");
    },
  });
  const form = card.querySelector("form");
  const button = card.querySelector(".check-answer-button");

  await form.dispatchEvent("submit");
  assert.equal(button.disabled, false);
});

test("renderQuestionsList deletes the right item even when inner span is click target", async () => {
  const doc = createMinimalDocument({ withViewTransition: true });
  const questionDiv = doc.createElement("div");
  const questionSection = doc.createElement("section");
  const questions = ["First?", "Second?", "Third?"];
  const deleted = [];

  renderQuestionsList({
    doc,
    questionDiv,
    questionSection,
    questions,
    onDelete: (q, idx) => deleted.push({ q, idx }),
  });

  assert.equal(questionSection.className, "visible");
  assert.equal(questionDiv.children.length, 3);

  // Simulate clicking the inner <span class="delete"> of the second <li>
  const secondLi = questionDiv.children[1];
  const deleteButton = secondLi.querySelector(".delete-button");
  const innerSpan = deleteButton.querySelector(".delete");
  await deleteButton.dispatchEvent("click", { target: innerSpan });

  assert.deepEqual(questions, ["First?", "Third?"]);
  assert.equal(questionDiv.children.length, 2);
  assert.deepEqual(deleted, [{ q: "Second?", idx: 1 }]);
});
