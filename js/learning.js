export const LANGUAGE_MAP = Object.freeze({
  en: "English",
  fr: "French",
  es: "Spanish",
  pt: "Portuguese",
  de: "German",
  it: "Italian",
  ja: "Japanese",
  jp: "Japanese",
  cy: "Welsh",
});

const SUPPORTED_TRANSLATOR_STATUSES = new Set([
  "available",
  "readilyAvailable",
  "downloadable",
  "downloadRequired",
  "downloading",
]);

const SUPPORTED_LANGUAGE_MODEL_STATUSES = new Set([
  "available",
  "readily",
  "readilyAvailable",
  "downloadable",
  "downloadRequired",
  "downloading",
  "after-download",
]);

export const ANSWER_RESPONSE_CONSTRAINT = Object.freeze({
  type: "object",
  properties: {
    correct: {
      type: "boolean",
      description: "True if the answer is correct, false otherwise.",
    },
    reason: {
      type: "string",
      description:
        "Explanation of the answer correctness. Help the user understand where they went wrong or could improve their answer. Tell them what the answer should have been if it can be determined",
    },
  },
  additionalProperties: false,
});

export const QUESTIONS_RESPONSE_CONSTRAINT = Object.freeze({
  type: "object",
  required: ["questions"],
  additionalProperties: false,
  properties: {
    questions: {
      type: "array",
      items: {
        type: "string",
      },
    },
  },
});

export function getLanguageName(code) {
  if (!code) return "";
  return LANGUAGE_MAP[code] || code;
}

export function isTranslatorAvailable(availability) {
  return SUPPORTED_TRANSLATOR_STATUSES.has(availability);
}

export function isLanguageModelAvailable(availability) {
  return SUPPORTED_LANGUAGE_MODEL_STATUSES.has(availability);
}

export function buildQuestionsPrompt({ proficiency, sourceLanguage }) {
  const languageName = getLanguageName(sourceLanguage);
  return `You are a language tutor helping a ${proficiency}.

Generate 20 to 30 questions in ${languageName} about the included image and description in <description>. The questions should be simple, clear and be something a ${proficiency} learner can answer.`;
}

export function buildAnswerCheckPrompt({
  proficiency,
  targetLanguage,
  questionTranslated,
  providedAnswer,
}) {
  const languageName = getLanguageName(targetLanguage);
  return `The user is a ${proficiency} learning ${languageName} and is trying to answer the provided question.

Question (${languageName}): ${questionTranslated}

Their answer in (${languageName}) is: ${providedAnswer}

Using the attached image and description (<description>) is the answer they provided correct?`;
}

export function parseQuestionsResponse(output) {
  const parsed = JSON.parse(output);
  const generatedJSONData = parsed?.questions;

  if (!Array.isArray(generatedJSONData)) {
    return ["No questions could be generated."];
  }

  const questions = generatedJSONData
    .filter((q) => typeof q === "string")
    .map((q) => q.trim())
    .filter((q) => q.length > 0);

  if (questions.length === 0) {
    return ["No questions could be generated."];
  }

  return questions;
}

export function parseAnswerResponse(output) {
  const parsed = JSON.parse(output);
  if (!parsed || typeof parsed.correct !== "boolean") {
    throw new Error("Invalid answer response format from LanguageModel.");
  }
  return {
    correct: parsed.correct,
    reason: typeof parsed.reason === "string" ? parsed.reason : undefined,
  };
}

export function runViewTransition(doc, callback) {
  if (doc && typeof doc.startViewTransition === "function") {
    return doc.startViewTransition(callback);
  }
  const result = callback();
  return {
    finished: Promise.resolve(result).then(() => undefined),
  };
}

export async function checkTranslationAvailability({
  translatorApi,
  sourceLanguage,
  targetLanguage,
  statusElement,
}) {
  statusElement.textContent = "Checking compatibility...";
  statusElement.className = "checking";

  if (!translatorApi || typeof translatorApi.availability !== "function") {
    console.warn("Translator API (window.Translator) not available.");
    statusElement.textContent = "Translator API not available.";
    statusElement.className = "unavailable";
    return false;
  }

  try {
    const availability = await translatorApi.availability({
      sourceLanguage,
      targetLanguage,
    });
    console.log(
      `Translator availability for ${sourceLanguage} -> ${targetLanguage}: ${availability}`
    );

    if (isTranslatorAvailable(availability)) {
      statusElement.textContent = `Language pair supported (${availability}).`;
      statusElement.className = "available";
      return true;
    }

    statusElement.textContent = `Language pair not supported (${availability}).`;
    statusElement.className = "unavailable";
    return false;
  } catch (error) {
    console.error("Error checking Translator availability:", error);
    statusElement.textContent = "Error checking compatibility.";
    statusElement.className = "unavailable";
    return false;
  }
}

export function createTranslationCard({
  doc,
  inputText,
  translation,
  idx,
  onCheckAnswer,
}) {
  const translationDiv = doc.createElement("div");
  translationDiv.className = "translation";
  translationDiv.style.viewTransitionName = "translation" + idx;

  const textQuestion = doc.createElement("div");
  textQuestion.className = "text-question";

  const questionContainer = doc.createElement("div");
  questionContainer.className = "question";

  const questionSpan = doc.createElement("span");
  questionSpan.className = "question-text";
  questionSpan.textContent = translation;

  const answerForm = doc.createElement("form");
  const answerInput = doc.createElement("input");
  answerInput.type = "text";
  answerInput.className = "answer-input";
  answerInput.placeholder = "Your answer here...";

  const answerButton = doc.createElement("button");
  answerButton.type = "submit";
  answerButton.className = "check-answer-button";
  answerButton.textContent = "Check";

  answerForm.appendChild(answerInput);
  answerForm.appendChild(answerButton);
  questionContainer.appendChild(questionSpan);
  questionContainer.appendChild(answerForm);

  const answerElement = doc.createElement("div");
  answerElement.className = "answer";

  const incorrectDiv = doc.createElement("div");
  incorrectDiv.className = "incorrect";

  const incorrectStatus = doc.createElement("p");
  const wrongImg = doc.createElement("img");
  wrongImg.src = "./images/wrong.svg";
  incorrectStatus.appendChild(wrongImg);
  incorrectStatus.appendChild(doc.createTextNode(" Incorrect"));

  const originalQuestionP = doc.createElement("p");
  originalQuestionP.textContent = `Question: ${inputText}`;

  incorrectDiv.appendChild(incorrectStatus);
  incorrectDiv.appendChild(originalQuestionP);

  const correctDiv = doc.createElement("div");
  correctDiv.className = "correct";
  const correctP = doc.createElement("p");
  const tickImg = doc.createElement("img");
  tickImg.src = "./images/tick.svg";
  correctP.appendChild(tickImg);
  correctP.appendChild(doc.createTextNode("Well done!"));
  correctDiv.appendChild(correctP);

  const reasonElement = doc.createElement("div");
  reasonElement.className = "reason";

  answerElement.appendChild(incorrectDiv);
  answerElement.appendChild(correctDiv);
  answerElement.appendChild(reasonElement);

  textQuestion.appendChild(questionContainer);
  textQuestion.appendChild(answerElement);
  translationDiv.appendChild(textQuestion);

  const processAnswer = async (event) => {
    event.preventDefault();
    event.stopPropagation();

    if (answerButton.disabled) {
      return;
    }

    answerButton.disabled = true;
    const userAnswer = answerInput.value;

    try {
      const { correct: isAnswerCorrect, reason } = await onCheckAnswer(
        inputText,
        translation,
        userAnswer
      );

      console.log("Answer correctness:", isAnswerCorrect);

      const transition = runViewTransition(doc, () => {
        answerElement.classList.remove("correct", "incorrect");
        answerElement.classList.add(isAnswerCorrect ? "correct" : "incorrect");
        if (!isAnswerCorrect && reason !== undefined) {
          reasonElement.textContent = reason;
        }
      });

      await transition.finished;

      const nextCard = translationDiv.nextElementSibling;
      if (nextCard && typeof nextCard.scrollIntoView === "function") {
        nextCard.scrollIntoView({
          container: "nearest",
        });
      }
    } catch (error) {
      console.error("Error checking answer:", error);
      answerButton.disabled = false;
    }
  };

  answerForm.addEventListener("submit", processAnswer);

  return translationDiv;
}

export function renderQuestionsList({
  doc,
  questionDiv,
  questionSection,
  questions,
  onDelete,
}) {
  if (!questions || questions.length === 0) {
    questionDiv.innerHTML = "<li>No questions generated.</li>";
    return;
  }

  questionDiv.innerHTML = "";
  questions.forEach((q, index) => {
    const li = doc.createElement("li");
    li.style.viewTransitionName = `question${index}`;

    const questionText = doc.createElement("span");
    questionText.textContent = `${q}`;

    const deleteButton = doc.createElement("button");
    deleteButton.type = "button";
    const deleteLabel = doc.createElement("span");
    deleteLabel.className = "delete";
    deleteLabel.textContent = "Delete";
    deleteButton.appendChild(deleteLabel);
    deleteButton.className = "delete-button";

    deleteButton.addEventListener("click", () => {
      li.style.viewTransitionName = "deleteQuestion";
      runViewTransition(doc, () => {
        let questionIdx = 0;
        let questionItr = li;
        while (questionItr.previousElementSibling) {
          questionIdx++;
          questionItr = questionItr.previousElementSibling;
        }
        li.remove();
        questions.splice(questionIdx, 1);
        console.log("Question deleted:", q);
        if (typeof onDelete === "function") {
          onDelete(q, questionIdx);
        }
      });
    });

    li.appendChild(questionText);
    li.appendChild(deleteButton);

    questionDiv.appendChild(li);
  });

  if (questionSection) {
    questionSection.className = "visible";
  }
}
