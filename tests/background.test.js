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

async function addTo(compose, field, name = "Novák, Jan", email = "jan@example.com") {
  const { state, send } = await loadBackground({ compose });
  await send({ type: "addRecipient", email, name, field });
  return plain({ to: state.compose.to, cc: state.compose.cc, bcc: state.compose.bcc });
}

const JAN = '"Novák, Jan" <jan@example.com>';

test("addRecipient: adds to the chosen field with a quoted name", async () => {
  assert.deepEqual(await addTo({ to: ["a@x.cz"] }, "to"), { to: ["a@x.cz", JAN], cc: [], bcc: [] });
  assert.deepEqual(await addTo({ to: ["a@x.cz"] }, "cc"), { to: ["a@x.cz"], cc: [JAN], bcc: [] });
  assert.deepEqual(await addTo({ to: ["a@x.cz"] }, "bcc"), { to: ["a@x.cz"], cc: [], bcc: [JAN] });
});

test("addRecipient: moves the address out of every other field, whichever is chosen", async () => {
  assert.deepEqual(await addTo({ cc: ["jan@example.com", "b@x.cz"] }, "to"), { to: [JAN], cc: ["b@x.cz"], bcc: [] });
  assert.deepEqual(await addTo({ bcc: ["Jan <JAN@example.com>"] }, "to"), { to: [JAN], cc: [], bcc: [] });
  assert.deepEqual(await addTo({ to: ["jan@example.com", "a@x.cz"] }, "cc"), { to: ["a@x.cz"], cc: [JAN], bcc: [] });
  assert.deepEqual(await addTo({ bcc: ["jan@example.com", "b@x.cz"] }, "cc"), { to: [], cc: [JAN], bcc: ["b@x.cz"] });
  assert.deepEqual(await addTo({ to: ["jan@example.com"], cc: ["Jan <jan@example.com>"] }, "bcc"), { to: [], cc: [], bcc: [JAN] });
});

test("addRecipient: an address already in the chosen field stays as it is written", async () => {
  assert.deepEqual(await addTo({ to: ["Jan <jan@example.com>"] }, "to"), { to: ["Jan <jan@example.com>"], cc: [], bcc: [] });
  assert.deepEqual(await addTo({ cc: ["jan@example.com"], bcc: ["jan@example.com"] }, "cc"), { to: [], cc: ["jan@example.com"], bcc: [] });
});

test("addRecipient: unknown fields and unusable addresses change nothing", async () => {
  for (const field of ["none", undefined, "to;cc", "TO", "from"]) {
    assert.deepEqual(await addTo({ to: ["a@x.cz"] }, field), { to: ["a@x.cz"], cc: [], bcc: [] }, String(field));
  }
  assert.deepEqual(await addTo({}, "to", "Evil", "x@y.cz\r\nBcc: z@w.cz"), { to: [], cc: [], bcc: [] });
});

test("getSettings: hands the compose window the trigger and the recipient field", async () => {
  assert.deepEqual(await (await loadBackground()).send({ type: "getSettings" }), {
    triggerCharacter: "@",
    addRecipientTo: "to"
  });
  const cc = await loadBackground({ settings: { addRecipientTo: "cc", triggerCharacter: "+" } });
  assert.deepEqual(await cc.send({ type: "getSettings" }), { triggerCharacter: "+", addRecipientTo: "cc" });
  const bad = await loadBackground({ settings: { addRecipientTo: "bcc" } });
  assert.equal((await bad.send({ type: "getSettings" })).addRecipientTo, "to");
});

test("loadSettings: carries the 1.0.x autoAddRecipient switch over to addRecipientTo", async () => {
  const off = await loadBackground({ settings: { autoAddRecipient: false } });
  assert.equal((await off.send({ type: "getSettings" })).addRecipientTo, "none");
  assert.deepEqual(plain(off.state.stored), { addRecipientTo: "none" });

  const on = await loadBackground({ settings: { autoAddRecipient: true } });
  assert.equal((await on.send({ type: "getSettings" })).addRecipientTo, "to");
  assert.deepEqual(plain(on.state.stored), { addRecipientTo: "to" });

  const both = await loadBackground({ settings: { autoAddRecipient: false, addRecipientTo: "cc" } });
  assert.equal((await both.send({ type: "getSettings" })).addRecipientTo, "cc");
  assert.deepEqual(plain(both.state.stored), { addRecipientTo: "cc" });

  const fresh = await loadBackground();
  assert.deepEqual(plain(fresh.state.stored), {});
});

// A card the way CardBook's "simpleMailRedirection.contacts" search returns it
function cardBookCard(fn, addresses, extra = {}) {
  return {
    fn,
    firstname: "",
    lastname: "",
    email: addresses.map((address) => [[address], ["TYPE=WORK"], "", []]),
    emails: addresses.slice(0, 1),
    isAList: false,
    ...extra
  };
}

test("getContacts: searches CardBook with the longest word and filters the rest", async () => {
  const { state, send } = await loadBackground();
  state.externalHandler = (extensionId, message) => {
    assert.equal(extensionId, "cardbook@vigneau.philippe");
    assert.equal(message.query, "simpleMailRedirection.contacts");
    return [
      cardBookCard("Jana Svobodová", ["jana@example.com", "svobodova@second.example"]),
      cardBookCard("Petr Svoboda", ["petr@example.com"]),
      cardBookCard("Team list", ["team@example.com"], { isAList: true })
    ];
  };
  const result = await send({ type: "getContacts", query: "jan svob" });
  assert.deepEqual(result, [
    { name: "Jana Svobodová", email: "jana@example.com" },
    { name: "Jana Svobodová", email: "svobodova@second.example" }
  ]);
  assert.equal(state.sentExternal.at(-1).message.search, "svob");
});

test("getContacts: CardBook is not asked for an empty query", async () => {
  const { state, send } = await loadBackground();
  state.externalHandler = () => [cardBookCard("Somebody", ["s@example.com"])];
  assert.deepEqual(await send({ type: "getContacts", query: "" }), []);
  assert.equal(state.sentExternal.length, 0);
});

test("getContacts: works without CardBook, and with the CardBook source switched off", async () => {
  const { send } = await loadBackground({ localContacts: people });
  assert.deepEqual(await send({ type: "getContacts", query: "ivan" }), [{ name: "Ivan Ivanov", email: "ivan@example.com" }]);

  const off = await loadBackground({ settings: { searchCardBook: false } });
  off.state.externalHandler = () => [cardBookCard("Somebody", ["s@example.com"])];
  assert.deepEqual(await off.send({ type: "getContacts", query: "some" }), []);
  assert.equal(off.state.sentExternal.length, 0);
});

test("getContacts: malformed CardBook answers are ignored", async () => {
  const { state, send } = await loadBackground();
  state.externalHandler = () => [
    null,
    "card",
    { fn: 42, email: "x@example.com" },
    { fn: "Bad", email: [["not-an-array"], [[null]], [["a@b\r\nBcc: c@d"]]] },
    { firstname: "First", lastname: "Last", email: [[["first@example.com"]]] }
  ];
  assert.deepEqual(await send({ type: "getContacts", query: "e" }), [{ name: "First Last", email: "first@example.com" }]);

  state.externalHandler = () => false;
  assert.deepEqual(await send({ type: "getContacts", query: "e" }), []);
});
