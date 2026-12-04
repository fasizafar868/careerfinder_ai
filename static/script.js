let isMuted = false;
let pendingSpeechRetry = null;
let featureNarrationTimer = null;
let featureNarrationToken = 0;
let greetingAdded = false;
let conversationHistory = [];
const maxConversationMessages = 20;
const guestChatResponse = "I would love to help you with your career guidance! But first, please Sign Up if you don't have an account, or Login to your account to get your queries answered on the Home Page.";
const studyRouteMatchers = [
  { id: "route-hssc", label: "HSSC / Intermediate", href: "https://ocas.punjab.gov.pk/", pattern: /\b(hssc|intermediate|fsc|ics|i\.com|fa|pre[- ]?medical|pre[- ]?engineering)\b/i },
  { id: "route-cambridge", label: "O / A Levels", href: "https://ibcc.edu.pk/", pattern: /\b(o[\s-]?levels?|a[\s-]?levels?|igcse|cambridge|ibcc|equivalence)\b/i },
  { id: "route-dae", label: "DAE Diploma", href: "https://tevta.gop.pk/", pattern: /\bdae\b|diploma of associate engineering|technical diploma/i },
  { id: "route-tvet", label: "TVET / NAVTTC", href: "https://navttc.gov.pk/student/", pattern: /\b(tvet|navttc|nvqf|vocational)\b|skills training|trade training/i },
  { id: "route-online", label: "Online / Distance", href: "https://www.aiou.edu.pk/oas-fresh-admission", pattern: /\b(online|distance|aiou|digiskills|virtual university)\b/i },
  { id: "route-university", label: "Associate / Bachelor", href: "https://www.hec.gov.pk/english/universities/pages/recognised.aspx", pattern: /\b(after hssc|after intermediate|after a[\s-]?levels?|bachelor|associate degree|university admission|post[- ]hssc)\b|\bbs\b/i }
];

function getRelatedStudyRoutes(query, response) {
  const queryMatches = studyRouteMatchers.filter((route) => route.pattern.test(query));
  const responseMatches = studyRouteMatchers.filter((route) => route.pattern.test(response));
  const matches = [...queryMatches, ...responseMatches]
    .filter((route, index, routes) => routes.findIndex((candidate) => candidate.id === route.id) === index)
    .slice(0, 3);
  return matches.length ? matches : [{ id: "study-routes", label: "Browse all study routes", href: "#study-routes" }];
}

function togglePassword(inputId) {
  const input = document.getElementById(inputId);
  if (!input) return;

  const visible = input.type === "password";
  input.type = visible ? "text" : "password";
  const button = input.closest(".auth-input")
    ? input.closest(".auth-input").querySelector("[data-password-toggle]")
    : null;
  if (button) {
    button.setAttribute("aria-pressed", String(visible));
    button.setAttribute("aria-label", visible ? "Hide password" : "Show password");
    button.title = visible ? "Hide password" : "Show password";
  }
}

function appendLinkedText(container, text) {
  const formattedTextPattern = /\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\((https:\/\/[^\s<>"')]+)\)|(https:\/\/[^\s<>"']+)/g;
  let cursor = 0;
  let match;

  function appendTextWithBreaks(value) {
    value.split(/\r?\n/).forEach((line, index) => {
      if (index) container.appendChild(document.createElement("br"));
      container.appendChild(document.createTextNode(line));
    });
  }

  while ((match = formattedTextPattern.exec(text)) !== null) {
    appendTextWithBreaks(text.slice(cursor, match.index));
    if (match[1]) {
      const strong = document.createElement("strong");
      strong.textContent = match[1];
      container.appendChild(strong);
      cursor = match.index + match[0].length;
      continue;
    }

    const markdownLink = Boolean(match[2]);
    const rawUrl = markdownLink ? match[3] : match[4];
    const punctuation = markdownLink ? null : rawUrl.match(/[),.!?;:]+$/);
    const trailingText = punctuation ? punctuation[0] : "";
    const urlText = trailingText ? rawUrl.slice(0, -trailingText.length) : rawUrl;
    let parsedUrl = null;
    try {
      parsedUrl = new URL(urlText);
    } catch (error) {
      parsedUrl = null;
    }

    if (parsedUrl && parsedUrl.protocol === "https:") {
      const link = document.createElement("a");
      link.href = parsedUrl.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = markdownLink ? match[2] : urlText;
      container.appendChild(link);
      if (trailingText) container.appendChild(document.createTextNode(trailingText));
    } else {
      appendTextWithBreaks(match[0]);
    }
    cursor = match.index + match[0].length;
  }

  appendTextWithBreaks(text.slice(cursor));
}

function fallbackCopyText(text) {
  if (typeof document.execCommand !== "function") return false;

  const copyField = document.createElement("textarea");
  copyField.value = text;
  copyField.setAttribute("readonly", "");
  copyField.style.position = "fixed";
  copyField.style.opacity = "0";
  document.body.appendChild(copyField);
  try {
    copyField.select();
    return document.execCommand("copy");
  } finally {
    document.body.removeChild(copyField);
  }
}

async function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch (clipboardError) {
      if (fallbackCopyText(text)) return;
      throw clipboardError;
    }
  }
  if (!fallbackCopyText(text)) throw new Error("Clipboard access is unavailable.");
}

function addMessage(text, sender, relatedRoutes = []) {
  const messages = document.getElementById("chatMessages");
  const bubble = document.createElement("div");
  bubble.className = `message ${sender}`;
  appendLinkedText(bubble, text);
  if (sender === "bot" && relatedRoutes.length) {
    const routeLinks = document.createElement("div");
    routeLinks.className = "message-route-links";
    relatedRoutes.forEach((route) => {
      const link = document.createElement("a");
      link.className = "message-route-link";
      link.href = route.href;
      link.textContent = route.href.startsWith("https://") ? `Open ${route.label}` : route.label;
      if (route.href.startsWith("https://")) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
      routeLinks.appendChild(link);
    });
    bubble.appendChild(routeLinks);
  }
  if (sender === "bot" && text === guestChatResponse) {
    const authLinks = document.createElement("div");
    authLinks.className = "message-auth-links";
    [
      { href: "/signup", label: "[Sign Up]" },
      { href: "/login", label: "[Login]" }
    ].forEach((item) => {
      const link = document.createElement("a");
      link.href = item.href;
      link.textContent = item.label;
      authLinks.appendChild(link);
    });
    bubble.appendChild(authLinks);
  }
  if (sender === "bot") {
    const actions = document.createElement("div");
    actions.className = "message-actions";
    const copyButton = document.createElement("button");
    copyButton.className = "message-copy-button";
    copyButton.type = "button";
    copyButton.textContent = "📋";
    copyButton.setAttribute("aria-label", "Copy Flora's response");
    copyButton.title = "Copy Flora's response";
    const copyStatus = document.createElement("span");
    copyStatus.className = "sr-only message-copy-status";
    copyStatus.setAttribute("role", "status");
    copyStatus.setAttribute("aria-live", "polite");
    copyButton.addEventListener("click", async () => {
      copyButton.disabled = true;
      try {
        await copyToClipboard(text);
        copyButton.textContent = "✅";
        copyButton.setAttribute("aria-label", "Flora's response copied");
        copyButton.title = "Copied";
        copyStatus.textContent = "Flora's response copied to clipboard.";
        if (copyButton.copyResetTimer) window.clearTimeout(copyButton.copyResetTimer);
        copyButton.copyResetTimer = window.setTimeout(() => {
          copyButton.textContent = "📋";
          copyButton.setAttribute("aria-label", "Copy Flora's response");
          copyButton.title = "Copy Flora's response";
          copyButton.copyResetTimer = null;
        }, 2000);
      } catch (error) {
        console.error("Could not copy Flora's response.", error);
        copyButton.setAttribute("aria-label", "Retry copying Flora's response");
        copyButton.title = "Copy failed";
        copyStatus.textContent = "Copy failed. Select Flora's response and copy it manually.";
      } finally {
        copyButton.disabled = false;
      }
    });
    actions.appendChild(copyButton);
    actions.appendChild(copyStatus);
    bubble.appendChild(actions);
  }
  messages.appendChild(bubble);
  messages.scrollTop = messages.scrollHeight;
}

function clearSpeechRetry() {
  if (!pendingSpeechRetry) return;

  document.removeEventListener("pointerdown", pendingSpeechRetry);
  document.removeEventListener("keydown", pendingSpeechRetry);
  pendingSpeechRetry = null;
}

function speakText(text, retryOnInteraction) {
  if (isMuted) return;
  if (!("speechSynthesis" in window)) return;

  clearSpeechRetry();
  const synthesis = window.speechSynthesis;
  const spokenText = text
    .replace(/https:\/\/\S+/g, "official source link")
    .replace(/\*/g, "")
    .replace(/[\u2010-\u2015\u2212-]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n+\s*/g, ". ")
    .trim();
  if (!spokenText) return;
  const utterance = new SpeechSynthesisUtterance(spokenText);
  utterance.lang = "en-US";
  utterance.rate = 0.96;
  utterance.pitch = 1.02;

  let started = false;
  const retry = () => {
    clearSpeechRetry();
    if (!started && !isMuted) speakText(text);
  };
  utterance.onstart = () => {
    started = true;
    clearSpeechRetry();
  };

  if (retryOnInteraction) {
    pendingSpeechRetry = retry;
    document.addEventListener("pointerdown", retry);
    document.addEventListener("keydown", retry);
  }

  synthesis.cancel();
  synthesis.speak(utterance);
}

function stopFeatureNarration() {
  featureNarrationToken += 1;
  if (featureNarrationTimer) {
    window.clearInterval(featureNarrationTimer);
    featureNarrationTimer = null;
  }
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

function startFeatureNarration() {
  const narration = document.getElementById("featureNarrationText");
  if (!narration) return;

  const narrationToken = featureNarrationToken + 1;
  featureNarrationToken = narrationToken;
  const isCurrentNarration = () => narrationToken === featureNarrationToken;
  const text = "Hi, I'm Flora, your AI career companion. I offer personalized guidance for students after matric. I'll ask about your interests and stream, then help you explore suitable degrees and career paths. I can also help you find admission updates and scholarships, so you can plan your next steps with confidence.";
  const words = text.match(/\S+/g) || [];
  const wordStarts = [];
  const wordElements = [];
  let textOffset = 0;
  narration.replaceChildren();

  words.forEach((word, index) => {
    const wordElement = document.createElement("span");
    wordElement.className = "feature-word";
    wordStarts.push(textOffset);
    wordElements.push(wordElement);
    narration.appendChild(wordElement);
    if (index < words.length - 1) narration.appendChild(document.createTextNode(" "));
    textOffset += word.length + 1;
  });

  let revealedThrough = -1;
  const revealThrough = (index) => {
    const lastWord = Math.min(index, words.length - 1);
    for (let wordIndex = revealedThrough + 1; wordIndex <= lastWord; wordIndex += 1) {
      wordElements[wordIndex].textContent = words[wordIndex];
      wordElements[wordIndex].classList.add("is-visible");
    }
    revealedThrough = Math.max(revealedThrough, lastWord);
  };
  const startTimedReveal = () => {
    if (!isCurrentNarration()) return;
    if (featureNarrationTimer) window.clearInterval(featureNarrationTimer);
    featureNarrationTimer = window.setInterval(() => {
      if (!isCurrentNarration()) {
        window.clearInterval(featureNarrationTimer);
        featureNarrationTimer = null;
        return;
      }
      revealThrough(revealedThrough + 1);
      if (revealedThrough >= words.length - 1) {
        window.clearInterval(featureNarrationTimer);
        featureNarrationTimer = null;
      }
    }, 360);
  };

  if (isMuted || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
    startTimedReveal();
    return;
  }

  clearSpeechRetry();
  const synthesis = window.speechSynthesis;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  let receivedBoundary = false;
  let speechStarted = false;
  let boundaryFallbackTimer = null;
  const speechStartFallbackTimer = window.setTimeout(() => {
    if (!speechStarted) startTimedReveal();
  }, 800);

  utterance.onstart = () => {
    if (!isCurrentNarration()) return;
    speechStarted = true;
    window.clearTimeout(speechStartFallbackTimer);
    revealThrough(0);
    boundaryFallbackTimer = window.setTimeout(() => {
      if (!receivedBoundary) startTimedReveal();
    }, 700);
  };
  utterance.onboundary = (event) => {
    if (!isCurrentNarration()) return;
    if (typeof event.charIndex !== "number") return;
    receivedBoundary = true;
    if (boundaryFallbackTimer) window.clearTimeout(boundaryFallbackTimer);
    if (featureNarrationTimer) {
      window.clearInterval(featureNarrationTimer);
      featureNarrationTimer = null;
    }
    let wordIndex = 0;
    for (let index = 1; index < wordStarts.length; index += 1) {
      if (wordStarts[index] > event.charIndex) break;
      wordIndex = index;
    }
    revealThrough(wordIndex);
  };
  utterance.onend = () => {
    if (!isCurrentNarration()) return;
    window.clearTimeout(speechStartFallbackTimer);
    if (boundaryFallbackTimer) window.clearTimeout(boundaryFallbackTimer);
    if (featureNarrationTimer) {
      window.clearInterval(featureNarrationTimer);
      featureNarrationTimer = null;
    }
    revealThrough(words.length - 1);
  };
  utterance.onerror = () => {
    if (!isCurrentNarration()) return;
    window.clearTimeout(speechStartFallbackTimer);
    if (boundaryFallbackTimer) window.clearTimeout(boundaryFallbackTimer);
    startTimedReveal();
  };

  synthesis.cancel();
  synthesis.speak(utterance);
}

async function sendMessage() {
  const input = document.getElementById("chatInput");
  const error = document.getElementById("chatError");
  const message = input.value.trim();

  if (!message) return;

  addMessage(message, "user");
  input.value = "";
  error.textContent = "";

  if (document.body.dataset.chatMode === "guest") {
    addMessage(guestChatResponse, "bot");
    speakText(guestChatResponse);
    return;
  }

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, history: conversationHistory })
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Flora couldn't answer just now.");
    conversationHistory.push(
      { role: "user", content: message },
      { role: "assistant", content: data.response }
    );
    conversationHistory = conversationHistory.slice(-maxConversationMessages);
    addMessage(data.response, "bot", getRelatedStudyRoutes(message, data.response));
    const widget = document.querySelector(".chat-widget");
    if (widget && widget.classList.contains("is-open")) {
      speakText(data.response);
    }
  } catch (requestError) {
    error.textContent = requestError.message || "Unable to reach Flora. Please try again.";
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("chatForm");
  const widget = document.querySelector(".chat-widget");
  const launcher = document.getElementById("floraLauncher");
  const closeButton = document.querySelector(".chat-close");
  const expandButton = document.querySelector(".chat-expand");
  const backdrop = document.getElementById("chatBackdrop");
  const muteButton = document.querySelector(".chat-mute");
  const floraImage = document.querySelector(".flora-image");
  const robotFallback = document.getElementById("robotFallback");
  const featureButton = document.getElementById("showAiFeatures");
  const featureModal = document.getElementById("aiFeaturesModal");
  const input = document.getElementById("chatInput");
  let closeTimer = null;
  let backdropTimer = null;
  let inputFocusTimer = null;

  const setExpanded = (expanded) => {
    if (!widget || !expandButton) return;
    widget.classList.toggle("chat-expanded", expanded);
    expandButton.setAttribute("aria-pressed", String(expanded));
    const label = expanded ? "Restore chat size" : "Expand chat";
    expandButton.setAttribute("aria-label", label);
    expandButton.title = label;

    if (!backdrop) return;
    if (backdropTimer) window.clearTimeout(backdropTimer);
    if (expanded) {
      backdrop.hidden = false;
      window.requestAnimationFrame(() => backdrop.classList.add("is-visible"));
    } else {
      backdrop.classList.remove("is-visible");
      backdropTimer = window.setTimeout(() => {
        backdrop.hidden = true;
      }, 180);
    }
  };

  const openChat = (focusInput = true) => {
    if (!widget) return;
    if (closeTimer) window.clearTimeout(closeTimer);
    document.body.classList.add("news-chat-open");
    widget.hidden = false;
    widget.setAttribute("aria-hidden", "false");
    if (launcher) {
      launcher.hidden = true;
      launcher.setAttribute("aria-expanded", "true");
    }
    window.requestAnimationFrame(() => widget.classList.add("is-open"));

    if (form && !greetingAdded) {
      const greeting = document.body.dataset.chatMode === "guest"
        ? "Hi, I'm Flora. Welcome to CareerFinder AI! I'm here for career guidance. Sign up or log in to get answers to your questions."
        : "Hi, I am Flora. Welcome to CareerFinder AI. I am your virtual career counselor. Tell me about your query, and I will do my best to help. Thank you.";
      addMessage(greeting, "bot");
      greetingAdded = true;
      speakText(greeting, true);
    }
    if (inputFocusTimer) window.clearTimeout(inputFocusTimer);
    if (input && focusInput) {
      inputFocusTimer = window.setTimeout(() => {
        if (!widget.hidden) input.focus();
        inputFocusTimer = null;
      }, 120);
    }
  };

  const closeChat = () => {
    if (!widget) return;
    setExpanded(false);
    document.body.classList.remove("news-chat-open");
    widget.classList.remove("is-open");
    clearSpeechRetry();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    if (inputFocusTimer) window.clearTimeout(inputFocusTimer);
    if (launcher) {
      launcher.hidden = false;
      launcher.setAttribute("aria-expanded", "false");
    }
    if (closeTimer) window.clearTimeout(closeTimer);
    closeTimer = window.setTimeout(() => {
      widget.hidden = true;
      widget.setAttribute("aria-hidden", "true");
    }, 220);
    if (launcher) launcher.focus();
  };

  document.querySelectorAll("[data-password-toggle]").forEach((button) => {
    button.addEventListener("click", () => togglePassword(button.dataset.passwordToggle));
  });

  if (launcher) launcher.addEventListener("click", openChat);
  if (closeButton) closeButton.addEventListener("click", closeChat);
  if (expandButton) {
    expandButton.addEventListener("click", () => {
      if (!widget) return;
      setExpanded(!widget.classList.contains("chat-expanded"));
    });
  }
  if (backdrop) backdrop.addEventListener("click", () => setExpanded(false));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !widget || widget.hidden) return;
    if (widget.classList.contains("chat-expanded")) {
      setExpanded(false);
      if (expandButton) expandButton.focus();
    } else {
      closeChat();
    }
  });

  if (form) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      sendMessage();
    });
  }

  if (muteButton) {
    muteButton.addEventListener("click", () => {
      isMuted = !isMuted;
      muteButton.classList.toggle("is-muted", isMuted);
      if (isMuted) {
        clearSpeechRetry();
        if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      }

      const label = isMuted ? "Unmute Flora's voice" : "Mute Flora's voice";
      muteButton.setAttribute("aria-label", label);
      muteButton.setAttribute("aria-pressed", String(isMuted));
      muteButton.title = label;
    });
  }

  document.querySelectorAll("[data-chat-prompt]").forEach((promptButton) => {
    promptButton.addEventListener("click", () => {
      if (!widget || !input) return;
      if (widget.hidden) openChat();
      input.value = promptButton.dataset.chatPrompt;
      input.focus();
    });
  });

  if (featureButton && featureModal) {
    const closeModal = () => {
      featureModal.classList.remove("is-open");
      stopFeatureNarration();
      window.setTimeout(() => {
        featureModal.hidden = true;
      }, 180);
      featureButton.focus();
    };

    featureButton.addEventListener("click", () => {
      stopFeatureNarration();
      featureModal.hidden = false;
      window.requestAnimationFrame(() => featureModal.classList.add("is-open"));
      startFeatureNarration();
      featureModal.querySelector(".feature-modal-close").focus();
    });
    featureModal.querySelectorAll("[data-close-features]").forEach((control) => {
      control.addEventListener("click", closeModal);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !featureModal.hidden) closeModal();
    });
  }

  if (floraImage && robotFallback) {
    floraImage.addEventListener("load", () => {
      robotFallback.hidden = true;
    });
    floraImage.addEventListener("error", () => {
      floraImage.hidden = true;
    });
    if (floraImage.complete && floraImage.naturalWidth > 0) {
      robotFallback.hidden = true;
    }
  }

  if (document.body.dataset.chatMode === "guest") openChat(false);

});
