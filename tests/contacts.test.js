"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { loadScript } = require("./load.js");

const C = loadScript("contacts.js", "WhorlContacts");

test("parseRecipient: bare address uses the address as the name", () => {
  assert.deepEqual(C.parseRecipient("jan@example.com"), {
    name: "jan@example.com",
    email: "jan@example.com"
  });
});

test("parseRecipient: name and angle-bracket address", () => {
  assert.deepEqual(C.parseRecipient("Jan Novák <jan@example.com>"), {
    name: "Jan Novák",
    email: "jan@example.com"
  });
});

test("parseRecipient: quoted name", () => {
  assert.deepEqual(C.parseRecipient('"Novák, Jan" <jan@example.com>'), {
    name: "Novák, Jan",
    email: "jan@example.com"
  });
});

test("parseRecipient: empty input and garbage", () => {
  assert.equal(C.parseRecipient(""), null);
  assert.equal(C.parseRecipient(null), null);
  assert.equal(C.parseRecipient("not an address"), null);
});

test("parseVCard: FN and EMAIL lines", () => {
  const vCard = [
    "BEGIN:VCARD",
    "VERSION:4.0",
    "FN:Jan Novák",
    "EMAIL;PREF=1:jan@example.com",
    "EMAIL:jan.novak@example.org",
    "END:VCARD"
  ].join("\r\n");
  assert.deepEqual(C.parseVCard(vCard), {
    name: "Jan Novák",
    emails: ["jan@example.com", "jan.novak@example.org"]
  });
});

test("matchesQuery: name or address, case-insensitive", () => {
  const contact = { name: "Jan Novák", email: "jan@example.com" };
  assert.ok(C.matchesQuery(contact, ""));
  assert.ok(C.matchesQuery(contact, "NOV"));
  assert.ok(C.matchesQuery(contact, "example"));
  assert.ok(!C.matchesQuery(contact, "petr"));
});

test("isBlocked: substring of name or address", () => {
  const contact = { name: "Jan Novák", email: "jan@example.com" };
  assert.ok(C.isBlocked(contact, ["EXAMPLE.COM"]));
  assert.ok(!C.isBlocked(contact, ["petr"]));
  assert.ok(!C.isBlocked(contact, []));
});
