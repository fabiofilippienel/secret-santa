"use strict";

const assert = require("node:assert/strict");
const Santa = require("./app.js");

function seededRandom(seed) {
  let state = seed >>> 0;
  return function (max) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % max;
  };
}

function ringConfig(count, exclusionsPerParticipant) {
  const participants = Array.from({ length: count }, function (_, index) { return "Persona " + index; });
  const pairs = new Map();
  for (let index = 0; index < count; index += 1) {
    for (let distance = 1; distance <= exclusionsPerParticipant; distance += 1) {
      const other = (index + distance) % count;
      const pair = [participants[index], participants[other]];
      const key = [index, other].sort(function (a, b) { return a - b; }).join("-");
      pairs.set(key, pair);
    }
  }
  return { participants: participants, exclusions: Array.from(pairs.values()) };
}

function denseTwoGroupConfig() {
  const participants = Array.from({ length: 50 }, function (_, index) { return "Gruppo " + index; });
  const exclusions = [];
  for (let groupStart of [0, 25]) {
    for (let first = groupStart; first < groupStart + 25; first += 1) {
      for (let second = first + 1; second < groupStart + 25; second += 1) {
        exclusions.push([participants[first], participants[second]]);
      }
    }
  }
  return { participants: participants, exclusions: exclusions };
}

function expectThrow(callback, pattern) {
  assert.throws(callback, pattern);
}

function runDeterministicTests() {
  const defaults = Santa.DEFAULT_CONFIG;
  assert.equal(Santa.validateConfig(defaults).length, 0, "l'esempio iniziale è valido");
  assert.equal(Santa.validateConfig({ participants: ["A", "B"], exclusions: [] }).length > 0, true, "rifiuta meno di 3 partecipanti");
  const maximum = {
    participants: Array.from({ length: 50 }, function (_, index) { return "Nome " + index; }),
    exclusions: []
  };
  assert.equal(Santa.validateConfig(maximum).length, 0, "accetta il massimo di 50 partecipanti");
  assert.match(Santa.validateConfig({
    participants: maximum.participants.concat("Nome 50"),
    exclusions: []
  })[0], /massimo 50/);
  assert.match(Santa.validateConfig({
    participants: [" Anna ", "anna", "Luca"],
    exclusions: []
  })[0], /univoci/);
  assert.match(Santa.validateConfig({
    participants: ["", "B", "C"],
    exclusions: []
  })[0], /non vuoto/);

  const noExclusions = Santa.generateAssignments(["A", "B", "C"], [], seededRandom(42));
  assert.equal(Santa.validateAssignments(["A", "B", "C"], [], noExclusions).valid, true, "estrae senza esclusioni");
  const defaultDraw = Santa.generateAssignments(defaults.participants, defaults.exclusions, seededRandom(43));
  assert.equal(Santa.validateAssignments(defaults.participants, defaults.exclusions, defaultDraw).valid, true, "rispetta vincoli di esempio");

  const unsolvable = {
    participants: ["A", "B", "C", "D"],
    exclusions: [["A", "B"], ["A", "D"], ["B", "D"]]
  };
  expectThrow(function () {
    Santa.generateAssignments(unsolvable.participants, unsolvable.exclusions, seededRandom(8));
  }, /non esiste un abbinamento completo/);

  const before = {
    participants: ["Anna", "Luca", "Marta", "Paolo"],
    exclusions: [["Anna", "Luca"], ["Marta", "Paolo"]]
  };
  const renamed = Santa.renameParticipant(before, "Anna", "Ada");
  assert.deepEqual(renamed.participants, ["Ada", "Luca", "Marta", "Paolo"]);
  assert.deepEqual(renamed.exclusions[0], ["Ada", "Luca"], "rinominare aggiorna le coppie");
  expectThrow(function () { Santa.renameParticipant(before, "Anna", "  "); }, /non vuoto/);
  expectThrow(function () { Santa.renameParticipant(before, "Anna", "Luca"); }, /già presente/);

  const withAddedPerson = Santa.addParticipant(before, "  Giulia  ");
  assert.equal(withAddedPerson.participants.at(-1), "Giulia");
  expectThrow(function () { Santa.addParticipant(before, " anna "); }, /già presente/);
  const full = { participants: maximum.participants, exclusions: [] };
  expectThrow(function () { Santa.addParticipant(full, "Altro"); }, /massimo 50/);

  const withPair = Santa.addExclusionPair(before, "Anna", "Marta");
  assert.equal(withPair.exclusions.length, 3);
  expectThrow(function () { Santa.addExclusionPair(before, "Anna", "Anna"); }, /diverse/);
  expectThrow(function () { Santa.addExclusionPair(before, "Anna", "Luca"); }, /già presente/);
  expectThrow(function () { Santa.addExclusionPair(before, "Anna", "Estraneo"); }, /presenti/);
  const withoutPair = Santa.removeExclusionPair(withPair, "Marta", "Anna");
  assert.equal(withoutPair.exclusions.length, 2, "rimuove la coppia anche in ordine inverso");
  const afterRemoval = Santa.removeParticipant(before, "Anna");
  assert.deepEqual(afterRemoval.participants, ["Luca", "Marta", "Paolo"]);
  assert.deepEqual(afterRemoval.exclusions, [["Marta", "Paolo"]], "rimuovere una persona elimina le sue esclusioni");

  const idSource = (function () {
    let next = 0;
    return {
      getRandomValues: function (array) {
        array.fill(next);
        next += 1;
        return array;
      }
    };
  })();
  const firstId = Santa.createDrawId(idSource);
  const secondId = Santa.createDrawId(idSource);
  assert.match(firstId, /^[a-f0-9]{32}$/);
  assert.notEqual(firstId, secondId, "ogni nuova estrazione usa un nuovo identificativo");
  const reveal = {
    donor: "Giorgia Rossi",
    recipient: "José",
    drawId: firstId,
    participants: ["Giorgia Rossi", "José", "Marta"]
  };
  const url = Santa.createShareUrl(reveal, "https://example.test/secret-santa/index.html?old=1#section");
  const parsedUrl = new URL(url);
  assert.equal(parsedUrl.searchParams.has("old"), false);
  assert.equal(parsedUrl.hash, "");
  const decoded = Santa.decodeReveal(parsedUrl.searchParams.get("reveal"));
  assert.deepEqual(decoded, reveal, "il link conserva nomi Unicode e i soli dati personali necessari");
  assert.deepEqual(Object.keys(decoded).sort(), ["donor", "drawId", "participants", "recipient"]);
  const legacyUrl = Santa.createShareUrl({
    donor: reveal.donor,
    recipient: reveal.recipient,
    drawId: reveal.drawId
  }, "https://example.test/index.html");
  const legacyReveal = Santa.decodeReveal(new URL(legacyUrl).searchParams.get("reveal"));
  assert.deepEqual(legacyReveal, {
    donor: reveal.donor,
    recipient: reveal.recipient,
    drawId: reveal.drawId
  }, "i link creati prima dell'elenco continuano a funzionare");
  expectThrow(function () {
    Santa.decodeReveal(Santa.encodeReveal({
      donor: "Giorgia Rossi",
      recipient: "José",
      drawId: firstId,
      participants: ["Giorgia Rossi", "Giorgia Rossi", "José"]
    }));
  }, /non è valido/);
  expectThrow(function () { Santa.decodeReveal("not-a-link"); }, /non è valido/);

  const oldLinkPayload = Santa.decodeReveal(new URL(url).searchParams.get("reveal"));
  const changedConfig = Santa.addParticipant(before, "Giulia");
  const newDraw = Santa.generateAssignments(changedConfig.participants, changedConfig.exclusions, seededRandom(987));
  const newId = Santa.createDrawId(idSource);
  Santa.createShareUrl({
    donor: Object.keys(newDraw)[0],
    recipient: newDraw[Object.keys(newDraw)[0]],
    drawId: newId
  }, "https://example.test/index.html");
  assert.deepEqual(Santa.decodeReveal(parsedUrl.searchParams.get("reveal")), oldLinkPayload,
    "il vecchio link resta decodificabile dopo modifiche e nuove estrazioni");

  const highExclusion = denseTwoGroupConfig();
  assert.equal(highExclusion.exclusions.length, 600, "scenario da 50 con molte esclusioni");
  assert.equal(Santa.validateAssignments(
    highExclusion.participants,
    highExclusion.exclusions,
    Santa.generateAssignments(highExclusion.participants, highExclusion.exclusions, seededRandom(777))
  ).valid, true, "trova un matching completo con molte esclusioni");

  console.log("Test deterministici: superati.");
}

function runTenThousandDraws() {
  const configurations = [
    { participants: ["Uno", "Due", "Tre"], exclusions: [] },
    Santa.DEFAULT_CONFIG,
    ringConfig(17, 2),
    denseTwoGroupConfig()
  ];
  let runCount = 0;
  for (let index = 0; index < 10000; index += 1) {
    const config = configurations[index % configurations.length];
    const assignments = Santa.generateAssignments(
      config.participants,
      config.exclusions,
      seededRandom(index + 1)
    );
    const result = Santa.validateAssignments(config.participants, config.exclusions, assignments);
    assert.equal(result.valid, true, "sorteggio " + index + ": " + result.reason);
    runCount += 1;
  }
  console.log("Sorteggi casualizzati verificati: " + runCount + " su 10.000.");
}

runDeterministicTests();
runTenThousandDraws();
