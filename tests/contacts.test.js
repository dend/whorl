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

test("formatRecipient: plain names are left unquoted", () => {
  assert.equal(C.formatRecipient("Jan Novák", "jan@example.com"), "Jan Novák <jan@example.com>");
});

test("formatRecipient: no name, or the address as the name, gives the bare address", () => {
  assert.equal(C.formatRecipient("", "jan@example.com"), "jan@example.com");
  assert.equal(C.formatRecipient(undefined, "jan@example.com"), "jan@example.com");
  assert.equal(C.formatRecipient("JAN@example.com", "jan@example.com"), "jan@example.com");
});

test("formatRecipient: names with specials are quoted", () => {
  assert.equal(C.formatRecipient("Novák, Jan", "jan@example.com"), '"Novák, Jan" <jan@example.com>');
  assert.equal(C.formatRecipient("J. Novák", "jan@example.com"), '"J. Novák" <jan@example.com>');
  assert.equal(C.formatRecipient("Jan (ICS)", "jan@example.com"), '"Jan (ICS)" <jan@example.com>');
  assert.equal(C.formatRecipient("jan@work", "jan@example.com"), '"jan@work" <jan@example.com>');
});

test("formatRecipient: quotes and backslashes in names are escaped", () => {
  assert.equal(
    C.formatRecipient('Jan "Honza" Novák', "jan@example.com"),
    '"Jan \\"Honza\\" Novák" <jan@example.com>'
  );
  assert.equal(C.formatRecipient("a\\b", "jan@example.com"), '"a\\\\b" <jan@example.com>');
});

test("formatRecipient: line breaks cannot reach the header", () => {
  assert.equal(
    C.formatRecipient("Jan\r\nBcc: evil@example.com", "jan@example.com"),
    '"Jan Bcc: evil@example.com" <jan@example.com>'
  );
  assert.equal(C.formatRecipient("Jan", "jan@example.com\r\nBcc: evil@example.com"), null);
});

test("formatRecipient: unusable addresses give null", () => {
  assert.equal(C.formatRecipient("Jan", ""), null);
  assert.equal(C.formatRecipient("Jan", "not-an-address"), null);
  assert.equal(C.formatRecipient("Jan", "a@b, c@d"), null);
  assert.equal(C.formatRecipient("Jan", "<a@b>"), null);
});

test("parseRecipient reads back what formatRecipient writes", () => {
  for (const name of ["Jan Novák", "Novák, Jan", 'Jan "Honza" Novák', "a\\b", "J. Novák <x>"]) {
    const formatted = C.formatRecipient(name, "jan@example.com");
    assert.deepEqual(C.parseRecipient(formatted), { name, email: "jan@example.com" }, formatted);
  }
});
