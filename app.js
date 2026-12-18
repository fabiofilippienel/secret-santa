(function () {
  "use strict";

  const STORAGE_KEY = "secret-santa-config-v1";
  const DEFAULT_CONFIG = {
    participants: ["Fabio", "Lucia", "Fabrizio", "Margherita", "Silvia"],
    exclusions: [
      ["Fabio", "Lucia"],
      ["Fabrizio", "Margherita"]
    ]
  };
  const encoder = typeof TextEncoder === "undefined" ? null : new TextEncoder();
  const decoder = typeof TextDecoder === "undefined" ? null : new TextDecoder();

  function normalizeName(name) {
    return name.trim().toLocaleLowerCase("it-IT");
  }

  function pairKey(first, second) {
    return [normalizeName(first), normalizeName(second)].sort().join("\u0000");
  }

  function cloneConfig(config) {
    return {
      participants: config.participants.slice(),
      exclusions: config.exclusions.map(function (pair) {
        return pair.slice();
      })
    };
  }

  function getStructureErrors(config) {
    const errors = [];
    if (!config || !Array.isArray(config.participants) || !Array.isArray(config.exclusions)) {
      return ["La configurazione non è valida."];
    }

    if (config.participants.length > 50) {
      errors.push("Puoi inserire al massimo 50 partecipanti.");
    }

    const participantsByKey = new Map();
    config.participants.forEach(function (name) {
      if (typeof name !== "string" || name.trim().length === 0) {
        errors.push("Ogni partecipante deve avere un nome non vuoto.");
        return;
      }
      const key = normalizeName(name);
      if (participantsByKey.has(key)) {
        errors.push("I nomi dei partecipanti devono essere univoci, ignorando maiuscole e spazi ai bordi.");
      } else {
        participantsByKey.set(key, name);
      }
    });

    const seenPairs = new Set();
    config.exclusions.forEach(function (pair) {
      if (!Array.isArray(pair) || pair.length !== 2 || pair.some(function (name) { return typeof name !== "string"; })) {
        errors.push("Una coppia incompatibile non è valida.");
        return;
      }
      const first = normalizeName(pair[0]);
      const second = normalizeName(pair[1]);
      if (first === second) {
        errors.push("Una persona non può formare una coppia incompatibile con sé stessa.");
        return;
      }
      if (!participantsByKey.has(first) || !participantsByKey.has(second)) {
        errors.push("Le coppie incompatibili devono riferirsi a partecipanti presenti.");
        return;
      }
      const key = pairKey(pair[0], pair[1]);
      if (seenPairs.has(key)) {
        errors.push("Le coppie incompatibili non possono essere duplicate.");
      } else {
        seenPairs.add(key);
      }
    });
    return errors;
  }

  function validateConfig(config) {
    const errors = getStructureErrors(config);
    if (config && Array.isArray(config.participants) && config.participants.length < 3) {
      errors.push("Servono almeno 3 partecipanti per generare un sorteggio.");
    }
    return errors;
  }

  function addParticipant(config, rawName) {
    const name = typeof rawName === "string" ? rawName.trim() : "";
    if (!name) {
      throw new Error("Inserisci un nome non vuoto.");
    }
    const next = cloneConfig(config);
    if (next.participants.length >= 50) {
      throw new Error("Puoi inserire al massimo 50 partecipanti.");
    }
    if (next.participants.some(function (participant) { return normalizeName(participant) === normalizeName(name); })) {
      throw new Error("Questo nome è già presente.");
    }
    next.participants.push(name);
    return next;
  }

  function renameParticipant(config, oldName, rawName) {
    const name = typeof rawName === "string" ? rawName.trim() : "";
    if (!name) {
      throw new Error("Inserisci un nome non vuoto.");
    }
    const oldKey = normalizeName(oldName);
    if (!config.participants.some(function (participant) { return normalizeName(participant) === oldKey; })) {
      throw new Error("Il partecipante da modificare non è presente.");
    }
    if (config.participants.some(function (participant) {
      return normalizeName(participant) !== oldKey && normalizeName(participant) === normalizeName(name);
    })) {
      throw new Error("Questo nome è già presente.");
    }
    return {
      participants: config.participants.map(function (participant) {
        return normalizeName(participant) === oldKey ? name : participant;
      }),
      exclusions: config.exclusions.map(function (pair) {
        return pair.map(function (participant) {
          return normalizeName(participant) === oldKey ? name : participant;
        });
      })
    };
  }

  function removeParticipant(config, name) {
    const key = normalizeName(name);
    return {
      participants: config.participants.filter(function (participant) { return normalizeName(participant) !== key; }),
      exclusions: config.exclusions.filter(function (pair) {
        return pair.every(function (participant) { return normalizeName(participant) !== key; });
      })
    };
  }

  function addExclusionPair(config, first, second) {
    const firstKey = normalizeName(first);
    const secondKey = normalizeName(second);
    if (firstKey === secondKey) {
      throw new Error("Scegli due persone diverse.");
    }
    const participantKeys = new Set(config.participants.map(normalizeName));
    if (!participantKeys.has(firstKey) || !participantKeys.has(secondKey)) {
      throw new Error("Scegli due partecipanti presenti nel gruppo.");
    }
    if (config.exclusions.some(function (pair) { return pairKey(pair[0], pair[1]) === pairKey(first, second); })) {
      throw new Error("Questa coppia incompatibile è già presente.");
    }
    const next = cloneConfig(config);
    next.exclusions.push([first, second]);
    return next;
  }

  function removeExclusionPair(config, first, second) {
    const key = pairKey(first, second);
    return {
      participants: config.participants.slice(),
      exclusions: config.exclusions.filter(function (pair) { return pairKey(pair[0], pair[1]) !== key; })
    };
  }

  function secureRandomIndex(max, cryptoSource) {
    if (!Number.isInteger(max) || max < 1) {
      throw new Error("Intervallo casuale non valido.");
    }
    if (max === 1) {
      return 0;
    }
    const source = cryptoSource || (typeof globalThis !== "undefined" ? globalThis.crypto : null);
    if (!source || typeof source.getRandomValues !== "function") {
      throw new Error("Il browser non supporta la generazione casuale sicura necessaria per il sorteggio.");
    }
    const range = 0x100000000;
    const limit = Math.floor(range / max) * max;
    const sample = new Uint32Array(1);
    do {
      source.getRandomValues(sample);
    } while (sample[0] >= limit);
    return sample[0] % max;
  }

  function shuffle(items, randomIndex) {
    const result = items.slice();
    for (let index = result.length - 1; index > 0; index -= 1) {
      const other = randomIndex(index + 1);
      if (!Number.isInteger(other) || other < 0 || other > index) {
        throw new Error("La sorgente casuale ha restituito un valore non valido.");
      }
      [result[index], result[other]] = [result[other], result[index]];
    }
    return result;
  }

  function generateAssignments(participants, exclusions, randomIndex) {
    const config = { participants: participants, exclusions: exclusions };
    const errors = validateConfig(config);
    if (errors.length > 0) {
      throw new Error(errors[0]);
    }
    const chooseIndex = randomIndex || function (max) { return secureRandomIndex(max); };
    const excludedPairs = new Set(exclusions.map(function (pair) { return pairKey(pair[0], pair[1]); }));
    const recipientsByDonor = new Map();
    const orderedDonors = shuffle(participants, chooseIndex);

    orderedDonors.forEach(function (donor) {
      const eligibleRecipients = participants.filter(function (recipient) {
        return normalizeName(recipient) !== normalizeName(donor) &&
          !excludedPairs.has(pairKey(donor, recipient));
      });
      recipientsByDonor.set(donor, shuffle(eligibleRecipients, chooseIndex));
    });

    const donorByRecipient = new Map();
    function augment(donor, visitedRecipients) {
      const choices = recipientsByDonor.get(donor);
      for (let index = 0; index < choices.length; index += 1) {
        const recipient = choices[index];
        const recipientKey = normalizeName(recipient);
        if (visitedRecipients.has(recipientKey)) {
          continue;
        }
        visitedRecipients.add(recipientKey);
        const currentDonor = donorByRecipient.get(recipientKey);
        if (currentDonor === undefined || augment(currentDonor, visitedRecipients)) {
          donorByRecipient.set(recipientKey, donor);
          return true;
        }
      }
      return false;
    }

    for (let index = 0; index < orderedDonors.length; index += 1) {
      if (!augment(orderedDonors[index], new Set())) {
        throw new Error("Con queste coppie incompatibili non esiste un abbinamento completo. Modifica le esclusioni e riprova.");
      }
    }

    const assignments = {};
    donorByRecipient.forEach(function (donor, recipientKey) {
      const recipient = participants.find(function (participant) { return normalizeName(participant) === recipientKey; });
      assignments[donor] = recipient;
    });
    const check = validateAssignments(participants, exclusions, assignments);
    if (!check.valid) {
      throw new Error("Non è stato possibile verificare il sorteggio. Nessun abbinamento è stato mostrato.");
    }
    return assignments;
  }

  function validateAssignments(participants, exclusions, assignments) {
    const participantKeys = new Set(participants.map(normalizeName));
    const donorKeys = Object.keys(assignments || {}).map(normalizeName);
    const recipientKeys = Object.values(assignments || {}).map(function (recipient) {
      return typeof recipient === "string" ? normalizeName(recipient) : "";
    });
    if (donorKeys.length !== participants.length || new Set(donorKeys).size !== participants.length ||
      donorKeys.some(function (key) { return !participantKeys.has(key); })) {
      return { valid: false, reason: "Il numero o l'identità dei donatori non corrisponde al gruppo." };
    }
    if (recipientKeys.length !== participants.length || new Set(recipientKeys).size !== participants.length ||
      recipientKeys.some(function (key) { return !participantKeys.has(key); })) {
      return { valid: false, reason: "Ogni partecipante deve ricevere esattamente un regalo." };
    }
    const excludedPairs = new Set(exclusions.map(function (pair) { return pairKey(pair[0], pair[1]); }));
    for (const donor of Object.keys(assignments)) {
      const recipient = assignments[donor];
      if (normalizeName(donor) === normalizeName(recipient)) {
        return { valid: false, reason: "Una persona non può pescare sé stessa." };
      }
      if (excludedPairs.has(pairKey(donor, recipient))) {
        return { valid: false, reason: "Il sorteggio contiene una coppia incompatibile." };
      }
    }
    return { valid: true, reason: "" };
  }

  function bytesToBase64Url(bytes) {
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function encodeReveal(payload) {
    if (!encoder) {
      throw new Error("Questo browser non supporta la codifica necessaria per creare i link personali.");
    }
    const revealPayload = {
      donor: payload.donor,
      recipient: payload.recipient,
      drawId: payload.drawId
    };
    if (Array.isArray(payload.participants)) {
      revealPayload.participants = payload.participants.slice();
    }
    return bytesToBase64Url(encoder.encode(JSON.stringify(revealPayload)));
  }

  function decodeReveal(encoded) {
    if (!decoder || typeof encoded !== "string" || !encoded) {
      throw new Error("Il link personale non è valido o non è supportato da questo browser.");
    }
    try {
      const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
      const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      const payload = JSON.parse(decoder.decode(bytes));
      const keys = payload && typeof payload === "object" ? Object.keys(payload).sort().join(",") : "";
      const hasParticipants = payload && Object.prototype.hasOwnProperty.call(payload, "participants");
      if ((keys !== "donor,drawId,recipient" && keys !== "donor,drawId,participants,recipient") ||
        typeof payload.donor !== "string" || !payload.donor.trim() ||
        typeof payload.recipient !== "string" || !payload.recipient.trim() ||
        typeof payload.drawId !== "string" || !/^[a-f0-9]{32}$/.test(payload.drawId)) {
        throw new Error("Formato non valido.");
      }
      const reveal = { donor: payload.donor, recipient: payload.recipient, drawId: payload.drawId };
      if (hasParticipants) {
        const rosterErrors = getStructureErrors({ participants: payload.participants, exclusions: [] });
        const rosterKeys = Array.isArray(payload.participants) ?
          payload.participants.map(normalizeName) : [];
        if (payload.participants.length < 3 || rosterErrors.length > 0 ||
          !rosterKeys.includes(normalizeName(payload.donor)) ||
          !rosterKeys.includes(normalizeName(payload.recipient))) {
          throw new Error("Elenco dei partecipanti non valido.");
        }
        reveal.participants = payload.participants.slice();
      }
      return reveal;
    } catch (error) {
      throw new Error("Il link personale non è valido o è stato danneggiato.");
    }
  }

  function createDrawId(cryptoSource) {
    const source = cryptoSource || (typeof globalThis !== "undefined" ? globalThis.crypto : null);
    if (!source || typeof source.getRandomValues !== "function") {
      throw new Error("Il browser non supporta la generazione casuale sicura necessaria per creare i link.");
    }
    const bytes = new Uint8Array(16);
    source.getRandomValues(bytes);
    return Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, "0"); }).join("");
  }

  function createShareUrl(payload, currentUrl) {
    const url = new URL(currentUrl);
    url.search = "";
    url.hash = "";
    url.searchParams.set("reveal", encodeReveal(payload));
    return url.toString();
  }

  const api = {
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    addExclusionPair: addExclusionPair,
    addParticipant: addParticipant,
    createDrawId: createDrawId,
    createShareUrl: createShareUrl,
    decodeReveal: decodeReveal,
    encodeReveal: encodeReveal,
    generateAssignments: generateAssignments,
    getStructureErrors: getStructureErrors,
    normalizeName: normalizeName,
    removeExclusionPair: removeExclusionPair,
    removeParticipant: removeParticipant,
    renameParticipant: renameParticipant,
    secureRandomIndex: secureRandomIndex,
    validateAssignments: validateAssignments,
    validateConfig: validateConfig
  };

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }

  const adminView = document.getElementById("admin-view");
  const revealView = document.getElementById("reveal-view");
  const notice = document.getElementById("notice");
  const participantInput = document.getElementById("participant-name");
  const participantCount = document.getElementById("participant-count");
  const participantList = document.getElementById("participants-list");
  const exclusionForm = document.getElementById("exclusion-form");
  const exclusionSelectA = document.getElementById("exclusion-person-a");
  const exclusionSelectB = document.getElementById("exclusion-person-b");
  const exclusionList = document.getElementById("exclusions-list");
  const resultsSection = document.getElementById("results-section");
  const drawResults = document.getElementById("draw-results");
  const verification = document.getElementById("verification");
  const verificationList = document.getElementById("verification-list");
  const testModeButton = document.getElementById("test-mode-button");
  let config;
  let testMode = false;
  let currentAssignments = null;
  let currentDrawId = null;

  function showMessage(message, type) {
    notice.textContent = message;
    notice.classList.toggle("error", type === "error");
    notice.hidden = !message;
  }

  function saveConfig() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        participants: config.participants,
        exclusions: config.exclusions
      }));
      return true;
    } catch (error) {
      showMessage("Impossibile salvare la configurazione in questo browser. Le modifiche resteranno disponibili solo finché la pagina è aperta.", "error");
      return false;
    }
  }

  function loadConfig() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === null) {
        return cloneConfig(DEFAULT_CONFIG);
      }
      const parsed = JSON.parse(saved);
      const errors = getStructureErrors(parsed);
      if (errors.length > 0) {
        showMessage("La configurazione salvata non è valida. È stato caricato l'esempio iniziale; puoi ripristinarlo o modificarlo.", "error");
        return cloneConfig(DEFAULT_CONFIG);
      }
      return cloneConfig(parsed);
    } catch (error) {
      showMessage("Non è stato possibile leggere la configurazione salvata. È stato caricato l'esempio iniziale.", "error");
      return cloneConfig(DEFAULT_CONFIG);
    }
  }

  function clearResults() {
    currentAssignments = null;
    currentDrawId = null;
    resultsSection.hidden = true;
    drawResults.replaceChildren();
    verificationList.replaceChildren();
    verification.open = false;
  }

  function updateVerificationVisibility() {
    verification.hidden = !testMode;
    verification.open = testMode;
    testModeButton.setAttribute("aria-pressed", String(testMode));
    testModeButton.textContent = "Modalità test: " + (testMode ? "attivata" : "disattivata");
  }

  function updateConfig(nextConfig, message) {
    config = nextConfig;
    clearResults();
    const saved = saveConfig();
    render();
    if (message && saved) {
      showMessage(message);
    }
    return saved;
  }

  function createListRow(label, buttonText, className, onClick) {
    const row = document.createElement("li");
    row.className = "list-row";
    const text = document.createElement("span");
    text.className = className;
    text.textContent = label;
    const actions = document.createElement("div");
    actions.className = "row-actions";
    const button = document.createElement("button");
    button.className = "icon-button" + (buttonText === "Rimuovi" ? " remove" : "");
    button.type = "button";
    button.textContent = buttonText;
    button.addEventListener("click", onClick);
    actions.append(button);
    row.append(text, actions);
    return row;
  }

  function renderParticipants() {
    participantCount.textContent = config.participants.length + " / 50";
    participantList.replaceChildren();
    if (config.participants.length === 0) {
      const empty = document.createElement("li");
      empty.className = "section-copy";
      empty.textContent = "Aggiungi almeno 3 persone per poter sorteggiare.";
      participantList.append(empty);
    }
    config.participants.forEach(function (name) {
      const row = document.createElement("li");
      row.className = "list-row";
      const label = document.createElement("span");
      label.className = "participant-name";
      label.textContent = name;
      const actions = document.createElement("div");
      actions.className = "row-actions";

      const editButton = document.createElement("button");
      editButton.className = "icon-button";
      editButton.type = "button";
      editButton.textContent = "Modifica";
      editButton.setAttribute("aria-label", "Modifica " + name);
      editButton.addEventListener("click", function () {
        const proposed = window.prompt("Modifica il nome del partecipante:", name);
        if (proposed === null) {
          return;
        }
        try {
          if (updateConfig(renameParticipant(config, name, proposed))) {
            showMessage("Nome del partecipante aggiornato.");
          }
        } catch (error) {
          showMessage(error.message, "error");
        }
      });

      const removeButton = document.createElement("button");
      removeButton.className = "icon-button remove";
      removeButton.type = "button";
      removeButton.textContent = "Rimuovi";
      removeButton.setAttribute("aria-label", "Rimuovi " + name);
      removeButton.addEventListener("click", function () {
        updateConfig(removeParticipant(config, name), "Partecipante rimosso; le sue coppie incompatibili sono state eliminate.");
      });
      actions.append(editButton, removeButton);
      row.append(label, actions);
      participantList.append(row);
    });
  }

  function renderExclusions() {
    [exclusionSelectA, exclusionSelectB].forEach(function (select) {
      const selected = select.value;
      select.replaceChildren(new Option("Scegli una persona", ""));
      config.participants.forEach(function (name) {
        select.add(new Option(name, name));
      });
      if (config.participants.includes(selected)) {
        select.value = selected;
      }
    });
    exclusionList.replaceChildren();
    if (config.exclusions.length === 0) {
      const empty = document.createElement("li");
      empty.className = "section-copy";
      empty.textContent = "Nessuna coppia incompatibile.";
      exclusionList.append(empty);
    }
    config.exclusions.forEach(function (pair) {
      exclusionList.append(createListRow(pair[0] + " & " + pair[1], "Rimuovi", "exclusion-label", function () {
        updateConfig(removeExclusionPair(config, pair[0], pair[1]), "Coppia incompatibile rimossa.");
      }));
    });
  }

  function render() {
    renderParticipants();
    renderExclusions();
    document.getElementById("draw-button").disabled = config.participants.length < 3;
  }

  function renderResults() {
    drawResults.replaceChildren();
    verificationList.replaceChildren();
    Object.entries(currentAssignments).forEach(function (entry, index) {
      const donor = entry[0];
      const recipient = entry[1];
      const row = document.createElement("li");
      row.className = "list-row result-row";
      const label = document.createElement("span");
      label.className = "participant-name";
      label.textContent = donor;
      const copyButton = document.createElement("button");
      copyButton.className = "button-copy";
      copyButton.type = "button";
      copyButton.textContent = "Copia link";
      copyButton.setAttribute("aria-label", "Copia il link per " + donor);
      copyButton.dataset.resultIndex = String(index);
      copyButton.addEventListener("click", async function () {
        try {
          const shareUrl = createShareUrl({
            donor: donor,
            recipient: recipient,
            drawId: currentDrawId,
            participants: config.participants
          }, window.location.href);
          if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
            throw new Error("Gli appunti non sono disponibili: copia manualmente l'indirizzo del link.");
          }
          await navigator.clipboard.writeText(shareUrl);
          showMessage("Link personale copiato per " + donor + ".");
        } catch (error) {
          showMessage(error.message || "Non è stato possibile copiare il link. Riprova o controlla i permessi degli appunti.", "error");
        }
      });
      row.append(label, copyButton);
      drawResults.append(row);

      const verificationRow = document.createElement("li");
      verificationRow.textContent = donor + " → " + recipient;
      verificationList.append(verificationRow);
    });
    resultsSection.hidden = false;
    updateVerificationVisibility();
  }

  function showPersonalReveal(encoded) {
    adminView.hidden = true;
    revealView.hidden = false;
    try {
      const reveal = decodeReveal(encoded);
      document.getElementById("reveal-message").textContent =
        reveal.donor + ", il tuo Secret Santa è " + reveal.recipient + ".";
      document.getElementById("reveal-description").textContent =
        "Il tuo compito è preparare un regalo per " + reveal.recipient +
        ". Una persona del gruppo ha pescato il tuo nome e si occuperà di un regalo per te.";
      if (Array.isArray(reveal.participants)) {
        const roster = document.getElementById("participant-roster");
        roster.replaceChildren();
        reveal.participants.forEach(function (name) {
          const item = document.createElement("li");
          item.textContent = name;
          roster.append(item);
        });
        document.getElementById("roster-section").hidden = false;
      }
    } catch (error) {
      document.getElementById("reveal-heading").textContent = "Link non valido";
      document.getElementById("reveal-message").textContent = error.message;
    }
  }

  const encodedReveal = new URLSearchParams(window.location.search).get("reveal");
  if (encodedReveal !== null) {
    showPersonalReveal(encodedReveal);
    return;
  }

  config = loadConfig();
  render();

  testModeButton.addEventListener("click", function () {
    testMode = !testMode;
    updateVerificationVisibility();
  });

  document.getElementById("participant-form").addEventListener("submit", function (event) {
    event.preventDefault();
    try {
      const saved = updateConfig(addParticipant(config, participantInput.value));
      participantInput.value = "";
      participantInput.focus();
      if (saved) {
        showMessage("Partecipante aggiunto.");
      }
    } catch (error) {
      showMessage(error.message, "error");
    }
  });

  exclusionForm.addEventListener("submit", function (event) {
    event.preventDefault();
    try {
      if (updateConfig(addExclusionPair(config, exclusionSelectA.value, exclusionSelectB.value))) {
        showMessage("Coppia incompatibile aggiunta.");
      }
    } catch (error) {
      showMessage(error.message, "error");
    }
  });

  document.getElementById("draw-button").addEventListener("click", function () {
    const errors = validateConfig(config);
    if (errors.length > 0) {
      showMessage(errors[0], "error");
      return;
    }
    try {
      const assignments = generateAssignments(config.participants, config.exclusions);
      const check = validateAssignments(config.participants, config.exclusions, assignments);
      if (!check.valid) {
        throw new Error("Il sorteggio non ha superato la verifica dei vincoli. Nessun risultato è stato mostrato.");
      }
      const drawId = createDrawId();
      currentAssignments = assignments;
      currentDrawId = drawId;
      renderResults();
      showMessage("Sorteggio completato. Ogni link rivela solo un abbinamento.");
      resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      clearResults();
      showMessage(error.message, "error");
    }
  });

  document.getElementById("reset-button").addEventListener("click", function () {
    updateConfig(cloneConfig(DEFAULT_CONFIG), "Esempio iniziale ripristinato.");
  });
})();
