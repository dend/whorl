"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { loadBackground, plain } = require("./fake-browser.js");

const people = [
  { fn: "Jan Novák", emails: ["jan@example.com", "jan.novak@home.example", "honza@third.example"] },
  { fn: "Ivan Ivanov", emails: ["ivan@example.com"] },
  { fn: "Michal Růžička", emails: ["ruzicka@example.com"] }
];

test("getContacts: finds every address of a contact, not only the first two", async () => {
  const { send } = await loadBackground({ localContacts: people });
  const result = await send({ type: "getContacts", query: "third" });
  assert.deepEqual(result, [{ name: "Jan Novák", email: "honza@third.example" }]);
});

test("getContacts: ignores diacritics and ranks word starts first", async () => {
  const { send } = await loadBackground({ localContacts: people });
  assert.deepEqual(await send({ type: "getContacts", query: "ruz" }), [
    { name: "Michal Růžička", email: "ruzicka@example.com" }
  ]);
  const nov = await send({ type: "getContacts", query: "nov" });
  assert.deepEqual(nov.map((c) => c.name), ["Jan Novák", "Jan Novák", "Jan Novák", "Ivan Ivanov"]);
});

test("getContacts: recipients come first, in field order, without duplicates", async () => {
  const { send } = await loadBackground({
    localContacts: people,
    compose: { to: ["Ivan Ivanov <ivan@example.com>"], cc: ['"Novák, Jan" <jan@example.com>'] }
  });
  const result = await send({ type: "getContacts", query: "" });
  assert.deepEqual(result.slice(0, 2), [
    { name: "Ivan Ivanov", email: "ivan@example.com" },
    { name: "Novák, Jan", email: "jan@example.com" }
  ]);
  assert.equal(result.filter((c) => c.email === "jan@example.com").length, 1);
});

test("getContacts: local address books are read once and re-read after a change", async () => {
  const { browser, state, send } = await loadBackground({ localContacts: people });
  await send({ type: "getContacts", query: "jan" });
  await send({ type: "getContacts", query: "ivan" });
  const localReads = () => state.lists.length;
  assert.equal(localReads(), 1);
  assert.deepEqual(plain(state.lists), ["local"], "remote books are never listed");

  state.localContacts = [...people, { fn: "Petr Nový", emails: ["petr@example.com"] }];
  browser.addressBooks.contacts.onCreated.fire({});
  assert.deepEqual(await send({ type: "getContacts", query: "petr" }), [{ name: "Petr Nový", email: "petr@example.com" }]);
  assert.equal(localReads(), 2);
});

test("getContacts: remote books are searched with the query, never for an empty one", async () => {
  const { state, send } = await loadBackground({
    remoteContacts: [{ fn: "Remote Person", emails: ["remote@ldap.example"] }]
  });
  await send({ type: "getContacts", query: "" });
  assert.equal(state.queries.filter((q) => q.includeLocal === false).length, 0);
  assert.deepEqual(await send({ type: "getContacts", query: "remote" }), [
    { name: "Remote Person", email: "remote@ldap.example" }
  ]);
  assert.deepEqual(plain(state.queries.at(-1)), { searchString: "remote", includeLocal: false });
});

test("getContacts: blocklist, maxResults and custom contacts", async () => {
  const { send } = await loadBackground({
    localContacts: people,
    settings: { blocklist: ["novak"], maxResults: 2, customContacts: [{ name: "Custom Člověk", email: "custom@example.com" }] }
  });
  const all = await send({ type: "getContacts", query: "" });
  assert.equal(all.length, 2);
  assert.ok(all.every((c) => !c.name.includes("Novák")));
  assert.deepEqual(await send({ type: "getContacts", query: "clov" }), [{ name: "Custom Člověk", email: "custom@example.com" }]);
});

test("ensureRecipientInTo: quotes the name and moves the address out of CC", async () => {
  const { state, send } = await loadBackground({ compose: { cc: ["jan@example.com"] } });
  await send({ type: "ensureRecipientInTo", email: "jan@example.com", name: "Novák, Jan" });
  assert.deepEqual(plain(state.compose.to), ['"Novák, Jan" <jan@example.com>']);
  assert.deepEqual(plain(state.compose.cc), []);
});
