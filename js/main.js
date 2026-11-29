import {
  ANSWER_RESPONSE_CONSTRAINT,
  QUESTIONS_RESPONSE_CONSTRAINT,
  buildAnswerCheckPrompt,
  buildQuestionsPrompt,
  checkTranslationAvailability as checkTranslationPairAvailability,
  createTranslationCard,
  getLanguageName,
  isLanguageModelAvailable,
  parseAnswerResponse,
  parseQuestionsResponse,
  renderQuestionsList,
  runViewTransition,
} from "./learning.js";

console.log("Language Learning Tool script loaded.");

// --- DOM Elements ---
const learningSection = document.getElementById("learning-section");
const translationSection = document.getElementById("translation-section");

const setupSection = document.getElementById("setup-section");
// Use standard select elements now
const sourceLanguageSelect = document.getElementById("source-language");
const targetLanguageSelect = document.getElementById("target-language");
const proficiencySelect = document.getElementById("proficiency");
const translatorStatusDiv = document.getElementById("translator-status");
// Other elements
const descriptionText = document.getElementById("description-text");
const questionSection = document.getElementById("question-section");
const questionDiv = document.getElementById("questions");

const cameraDialog = document.getElementById("camera-dialog");
const cameraVideo = document.getElementById("camera-video");
const cameraCanvas = document.getElementById("camera-canvas");
const cameraCaptureButton = document.getElementById("camera-capture-button");

const btnStart = document.getElementById("start");
const cameraButton = document.getElementById("camera-button");

// --- State ---
let sourceLanguage = "en"; // Default
let targetLanguage = "fr"; // Default
let proficiency = "beginner"; // Default
let currentImageBlob = null; // Store image data as Blob
let currentQuestions = [];
let languageModel = null; // Added for on-device AI model
let currentCameraStream = null; // To hold the active camera stream
let currentObjectUrl = null; // To hold temporary URL for Blob preview

// --- Initialization ---
async function initializeApp() {
  console.log("Initializing app...");
  // Set initial select values from state
  sourceLanguageSelect.value = sourceLanguage;
  targetLanguageSelect.value = targetLanguage;
  proficiencySelect.value = proficiency;
  await checkTranslationAvailability(); // Initial check

  addEventListeners();
  // Initialize the Language Model
  try {
    // Check if the API exists (now directly on window)
    if (typeof LanguageModel !== "undefined") {
      console.log("Checking availability...");
      const availability = await LanguageModel.availability({
        expectedInputs: [{ type: "image" }],
      });
      console.log("LanguageModel availability:", availability);
      if (!isLanguageModelAvailable(availability)) {
        console.error("LanguageModel not available for image input.");
        return "Error: Language Model not available for image input.";
      }
      console.log("Attempting to create LanguageModel...");
      // Assuming multimodal input is needed based on techContext flags
      languageModel = await LanguageModel.create({
        expectedInputs: [{ type: "image" }],
        monitor(m) {
          m.addEventListener("downloadprogress", (e) => {
            console.log(
              `Language Model: Image, Downloaded ${e.loaded} of ${e.total} bytes.`
            );
          });
        },
      });
      console.log("LanguageModel created successfully.");
    } else {
      console.error(
        "On-device Language Model API (LanguageModel) not available."
      );
      translatorStatusDiv.textContent += " (Language Model API unavailable)";
      translatorStatusDiv.className = "unavailable";
    }
  } catch (error) {
    console.error("Error creating LanguageModel:", error);
    translatorStatusDiv.textContent += " (Error initializing Language Model)";
    translatorStatusDiv.className = "unavailable";
  }

  console.log("App initialized.");
}

// --- Translator API Check ---
async function checkTranslationAvailability() {
  return checkTranslationPairAvailability({
    translatorApi: window.Translator,
    sourceLanguage,
    targetLanguage,
    statusElement: translatorStatusDiv,
  });
}

// --- Event Listeners ---
function addEventListeners() {
  sourceLanguageSelect.addEventListener("change", handleSourceLanguageChange);
  targetLanguageSelect.addEventListener("change", handleTargetLanguageChange);
  proficiencySelect.addEventListener("change", handleProficiencyChange);
  cameraButton.addEventListener("click", handleCameraButtonClick);

  btnStart.addEventListener("click", startTranslation);

  // Camera Dialog listeners
  cameraCaptureButton.addEventListener("click", handleCameraCapture);
  cameraDialog.addEventListener("close", stopCameraStream);
}

// --- Event Handlers ---
async function handleSourceLanguageChange(event) {
  const newValue = event.target.value;
  if (sourceLanguage !== newValue) {
    sourceLanguage = newValue;
    console.log("Source language changed to:", sourceLanguage);
    await checkTranslationAvailability();
  }
}

async function handleTargetLanguageChange(event) {
  const newValue = event.target.value;
  if (targetLanguage !== newValue) {
    targetLanguage = newValue;
    console.log("Target language changed to:", targetLanguage);
    await checkTranslationAvailability();
  }
}

function handleProficiencyChange(event) {
  const newValue = event.target.value;
  if (proficiency !== newValue) {
    proficiency = newValue;
    console.log("proficiency changed to:", proficiency);
  }
}

async function startTranslation() {
  console.log("Starting translation...");

  const canProceed = await checkTranslationAvailability();
  if (!canProceed) {
    alert(
      "Selected language pair is not supported for translation. Please choose different languages."
    );
    return;
  }

  const translator = await Translator.create({
    sourceLanguage,
    targetLanguage,
  });
  console.log("Translator initialized:", translator);

  translationSection.innerHTML = "";
  let idx = 0;

  for (const question of currentQuestions) {
    console.log("Translating question:", question);
    const translation = await translator.translate(question);
    console.log("Translation result:", translation);
    addTranslationToUI(question, translation, idx++);
  }

  runViewTransition(document, () => {
    translationSection.classList.add("visible");
    questionSection.classList.remove("visible");
  });
}

async function checkAnswer(questionSource, questionTranslated, providedAnswer) {
  const description = `<description>${descriptionText.textContent}</description>`;

  const answerModel = await LanguageModel.create({
    expectedInputs: [{ type: "text" }, { type: "image" }],
    monitor(m) {
      m.addEventListener("downloadprogress", (e) => {
        console.log(
          `Language Model: Text, Downloaded ${e.loaded} of ${e.total} bytes.`
        );
      });
    },
  });

  try {
    const prompt = buildAnswerCheckPrompt({
      proficiency,
      targetLanguage,
      questionTranslated,
      providedAnswer,
    });

    const output = await answerModel.prompt(
      [
        { type: "text", role: "system", content: prompt },
        {
          type: "image",
          role: "system",
          content: await createImageBitmap(currentImageBlob),
        },
        { type: "text", role: "user", content: description },
      ],
      {
        responseConstraint: ANSWER_RESPONSE_CONSTRAINT,
      }
    );

    console.log("Answer Model output:", output);
    return parseAnswerResponse(output);
  } finally {
    if (typeof answerModel?.destroy === "function") {
      answerModel.destroy();
    }
  }
}

function addTranslationToUI(inputText, translation, idx) {
  const translationDiv = createTranslationCard({
    doc: document,
    inputText,
    translation,
    idx,
    onCheckAnswer: checkAnswer,
  });
  translationSection.appendChild(translationDiv);
}

// --- Camera Permission and Handling ---
async function handleCameraButtonClick() {
  console.log("Camera button clicked");

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    alert("Camera access (getUserMedia) is not supported by your browser.");
    return;
  }

  await startCameraStream();
}

async function startCameraStream() {
  console.log("Starting camera stream...");
  try {
    currentCameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" }, // Prefer back camera
      audio: false,
    });
    cameraVideo.srcObject = currentCameraStream;
    // Ensure the video plays when the stream is ready
    cameraVideo.onloadedmetadata = async () => {
      const changeToToggle = runViewTransition(document, () => {
        setupSection.classList.add("move");
      });

      await changeToToggle.finished;

      runViewTransition(document, () => {
        cameraDialog.showModal();
        console.log("Camera stream active and dialog shown.");
      });
    };
  } catch (error) {
    console.error("Error accessing camera:", error);
    stopCameraStream(); // Clean up if stream partially started
  }
}

function stopCameraStream() {
  if (currentCameraStream) {
    console.log("Stopping camera stream tracks...");
    currentCameraStream.getTracks().forEach((track) => track.stop());
    currentCameraStream = null;
    cameraVideo.srcObject = null;
  }
  // DO NOT revoke URL here - it might still be needed for display by the img tag
}

async function handleCameraCapture() {
  console.log("Capturing photo...");
  if (!cameraVideo.srcObject) {
    console.error("Camera stream not active for capture.");
    return;
  }

  // Set canvas dimensions to match video stream dimensions
  cameraCanvas.width = cameraVideo.videoWidth;
  cameraCanvas.height = cameraVideo.videoHeight;

  // Draw the current video frame onto the canvas
  const context = cameraCanvas.getContext("2d");
  context.drawImage(cameraVideo, 0, 0, cameraCanvas.width, cameraCanvas.height);

  // Get the image data as a Blob
  cameraCanvas.toBlob(async (blob) => {
    if (!blob) {
      console.error("Canvas toBlob failed.");
      stopCameraStream();
      cameraDialog.close();
      return;
    }

    console.log("Photo captured as Blob:", blob);
    currentImageBlob = blob;

    // Create an Object URL for preview
    if (currentObjectUrl) {
      URL.revokeObjectURL(currentObjectUrl);
    }

    currentObjectUrl = URL.createObjectURL(blob);
    const newImage = new Image();
    newImage.id = "selected-image";
    newImage.src = currentObjectUrl;

    await new Promise((resolve) => {
      newImage.onload = () => {
        console.log("Image preview loaded.");
        resolve();
      };
    });

    const cameraParent = cameraVideo.parentElement;
    cameraParent.appendChild(newImage);

    const transition = runViewTransition(document, async () => {
      stopCameraStream();

      const imageParent = document.getElementById("image-display");
      imageParent.replaceChildren(newImage);
      imageParent.parentElement.classList.add("visible");

      cameraDialog.close();
    });

    await transition.finished;

    await checkAndProcessImage(currentImageBlob);
  }, "image/png");
}

// Helper function to avoid duplicating the check/process logic
async function checkAndProcessImage(imageBlob) {
  if (!imageBlob) {
    console.warn("checkAndProcessImage called with no Blob.");
    return;
  }
  console.log("Checking compatibility and processing image Blob...");

  descriptionText.textContent = "Checking languages...";

  const canProceed = await checkTranslationAvailability();
  if (canProceed) {
    await processImage(imageBlob);
  } else {
    alert(
      "Selected language pair is not supported for translation. Please choose different languages."
    );
    learningSection.hidden = true;
    descriptionText.textContent = "Description will appear here...";
    if (currentObjectUrl) {
      URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = null;
    }
  }
}

// --- Core Logic Functions ---
async function processImage(imageBlob) {
  if (!imageBlob) {
    console.error("processImage called without a Blob.");
    return;
  }

  descriptionText.textContent = "Generating description...";

  const description = await getImageDescription(imageBlob);
  descriptionText.textContent =
    description || "Could not generate description.";

  if (description && !description.startsWith("Error:")) {
    currentQuestions = await getQuestions(description, imageBlob);
    populateQuestions(currentQuestions);
  } else {
    currentQuestions = [];
  }
}

function populateQuestions(questions) {
  renderQuestionsList({
    doc: document,
    questionDiv,
    questionSection,
    questions,
  });
}

// --- API Functions ---
async function getImageDescription(imageBlob) {
  console.log("getImageDescription called with image Blob:", imageBlob);

  if (!imageBlob) {
    console.error("No image Blob provided to getImageDescription.");
    return "Error: No image data.";
  }

  try {
    console.log("Sending image Blob to LanguageModel for description...");
    const availability = await LanguageModel.availability({
      expectedInputs: [{ type: "image" }],
    });
    console.log("LanguageModel availability:", availability);
    if (!isLanguageModelAvailable(availability)) {
      console.error("LanguageModel not available for image input.");
      return "Error: Language Model not available for image input.";
    }

    if (typeof languageModel?.destroy === "function") {
      languageModel.destroy();
    }

    languageModel = await LanguageModel.create({
      expectedInputs: [{ type: "image" }, { type: "text" }],
      monitor(m) {
        m.addEventListener("downloadprogress", (e) => {
          console.log(
            `Language Model: Image, Downloaded ${e.loaded} of ${e.total} bytes.`
          );
        });
      },
    });

    const output = await languageModel.prompt([
      { role: "system", content: "You are an image description model." },
      {
        role: "user",
        content: [
          {
            type: "image",
            value: await createImageBitmap(imageBlob),
          },
          { role: "user", value: "describe this image", type: "text" },
        ],
      },
    ]);
    console.log("LanguageModel description output:", output);
    return output;
  } catch (error) {
    console.error("Error getting image description from LanguageModel:", error);
    return `Error generating description: ${error.message}`;
  }
}

async function getQuestions(description, imageBlob) {
  if (!languageModel) {
    console.error("LanguageModel not initialized.");
    return ["Error: Language Model not available."];
  }
  if (!description) {
    console.error("No description provided to getQuestions.");
    return ["Error: No description provided."];
  }

  try {
    console.log("Sending description to LanguageModel for questions...");
    const prompt = buildQuestionsPrompt({ proficiency, sourceLanguage });
    const sourceLanguageName = getLanguageName(sourceLanguage);
    const output = await languageModel.prompt(
      [
        { type: "text", role: "system", content: prompt },
        {
          type: "image",
          content: await createImageBitmap(imageBlob),
          role: "system",
        },
        {
          type: "text",
          role: "system",
          content: `<description>${description}</description>`,
        },
        {
          type: "text",
          role: "user",
          content: `The questions MUST be in ${sourceLanguageName}`,
        },
      ],
      {
        responseConstraint: QUESTIONS_RESPONSE_CONSTRAINT,
      }
    );
    console.log("LanguageModel questions output:", output);
    return parseQuestionsResponse(output);
  } catch (error) {
    console.error("Error getting questions from LanguageModel:", error);
    return [`Error generating questions: ${error.message}`];
  }
}

// --- Start the app ---
document.addEventListener("DOMContentLoaded", initializeApp);
