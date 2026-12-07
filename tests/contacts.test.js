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

test("parseVCard: grouped properties, as Google and Apple write them", () => {
  const vCard = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    "FN:Jan Novák",
    "item1.EMAIL;type=INTERNET;type=pref:jan@example.com",
    "item1.X-ABLabel:work",
    "item2.EMAIL;type=INTERNET:jan@home.example",
    "END:VCARD"
  ].join("\n");
  assert.deepEqual(C.parseVCard(vCard), {
    name: "Jan Novák",
    emails: ["jan@example.com", "jan@home.example"]
  });
});

test("parseVCard: parameters on FN and lower-case property names", () => {
  const vCard = "BEGIN:VCARD\r\nfn;CHARSET=UTF-8:Jan Novák\r\nemail;TYPE=\"work,voice\":jan@example.com\r\nEND:VCARD";
  assert.deepEqual(C.parseVCard(vCard), { name: "Jan Novák", emails: ["jan@example.com"] });
});

test("parseVCard: folded lines and escapes", () => {
  const vCard = [
    "BEGIN:VCARD",
    "FN:Novák\\, Jan\; jun",
    " ior",
    "EMAIL:jan.novak.with.a.very.long.address@exam",
    " ple.com",
    "END:VCARD"
  ].join("\r\n");
  assert.deepEqual(C.parseVCard(vCard), {
    name: "Novák, Jan; junior",
    emails: ["jan.novak.with.a.very.long.address@example.com"]
  });
});

test("parseVCard: name from N, then ORG, when FN is missing or empty", () => {
  assert.equal(C.parseVCard("BEGIN:VCARD\nN:Novák;Jan;Petr;Ing.;\nEMAIL:j@x.cz\nEND:VCARD").name, "Jan Petr Novák");
  assert.equal(C.parseVCard("BEGIN:VCARD\nFN:\nN:Novák;Jan;;;\nEND:VCARD").name, "Jan Novák");
  assert.equal(C.parseVCard("BEGIN:VCARD\nORG:Masaryk University;ICS\nEMAIL:x@muni.cz\nEND:VCARD").name, "Masaryk University");
  assert.equal(C.parseVCard("BEGIN:VCARD\nEMAIL:x@muni.cz\nEND:VCARD").name, "");
});

test("parseVCard: duplicate and mailto: addresses", () => {
  const vCard = "BEGIN:VCARD\nFN:Jan\nEMAIL:jan@example.com\nEMAIL;PREF=1:JAN@example.com\nEMAIL:mailto:j@example.org\nEND:VCARD";
  assert.deepEqual(C.parseVCard(vCard).emails, ["jan@example.com", "j@example.org"]);
});

test("parseVCard: empty input", () => {
  assert.deepEqual(C.parseVCard(""), { name: "", emails: [] });
  assert.deepEqual(C.parseVCard(undefined), { name: "", emails: [] });
});

test("parseVCard: N with several additional names and an escaped comma", () => {
  assert.equal(C.parseVCard("BEGIN:VCARD\nN:Novák\\, st.;Jan;Petr,Pavel;;\nEND:VCARD").name, "Jan Petr Pavel Novák, st.");
});

test("matchesQuery: ignores diacritics on both sides", () => {
  const contact = { name: "Michal Růžička", email: "ruzicka@example.com" };
  assert.ok(C.matchesQuery(contact, "ruz"));
  assert.ok(C.matchesQuery(contact, "RŮŽ"));
  assert.ok(C.matchesQuery({ name: "Michal Ruzicka", email: "m@example.com" }, "růž"));
});

test("matchesQuery: every term has to match, in any order", () => {
  const contact = { name: "Jan Novák", email: "jan@example.com" };
  assert.ok(C.matchesQuery(contact, "jan nov"));
  assert.ok(C.matchesQuery(contact, "nov jan"));
  assert.ok(C.matchesQuery(contact, "novák example"));
  assert.ok(!C.matchesQuery(contact, "jan petr"));
  assert.ok(C.matchesQuery(contact, "   "));
});

test("matchRank: word starts rank before matches inside words", () => {
  assert.equal(C.matchRank({ name: "Jan Novák", email: "jan@example.com" }, "nov"), 0);
  assert.equal(C.matchRank({ name: "Ivan Ivanov", email: "ivan@example.com" }, "nov"), 1);
  assert.equal(C.matchRank({ name: "", email: "jan.novak@example.com" }, "nov"), 0);
  assert.equal(C.matchRank({ name: "Jan Novák", email: "x@y" }, ""), 0);
});

test("isBlocked: ignores diacritics and empty entries", () => {
  assert.ok(C.isBlocked({ name: "Jan Novák", email: "jan@example.com" }, ["novak"]));
  assert.ok(!C.isBlocked({ name: "Jan Novák", email: "jan@example.com" }, ["", "  "]));
});

test("resolveRecipientField: accepts to, cc and none, falls back to to", () => {
  for (const field of ["to", "cc", "none"]) {
    assert.equal(C.resolveRecipientField(field), field);
  }
  for (const value of [undefined, null, "bcc", "TO", 1]) {
    assert.equal(C.resolveRecipientField(value), "to");
  }
});

test("shortcutActions: Enter does the default, Shift and Ctrl the other two, Ctrl+Shift adds to Bcc", () => {
  assert.deepEqual({ ...C.shortcutActions("to") }, { plain: "to", shift: "cc", ctrl: "none", ctrlShift: "bcc" });
  assert.deepEqual({ ...C.shortcutActions("cc") }, { plain: "cc", shift: "to", ctrl: "none", ctrlShift: "bcc" });
  assert.deepEqual({ ...C.shortcutActions("none") }, { plain: "none", shift: "to", ctrl: "cc", ctrlShift: "bcc" });
  assert.deepEqual({ ...C.shortcutActions("bogus") }, { ...C.shortcutActions("to") });
});

test("shortcutFor: the modifiers of each field's shortcut", () => {
  for (const def of ["to", "cc", "none"]) {
    for (const field of ["to", "cc", "none", "bcc"]) {
      const { shift, ctrl } = C.shortcutFor(def, field);
      assert.equal(C.pickFor(def, { shift, ctrl }).field, field, `${def}/${field}`);
    }
  }
});

test("pickFor: Alt adds to the field without the mention, and does nothing for mention-only", () => {
  assert.deepEqual({ ...C.pickFor("to", {}) }, { field: "to", mention: true });
  assert.deepEqual({ ...C.pickFor("to", { shift: true }) }, { field: "cc", mention: true });
  assert.deepEqual({ ...C.pickFor("to", { ctrl: true }) }, { field: "none", mention: true });
  assert.deepEqual({ ...C.pickFor("to", { ctrl: true, shift: true }) }, { field: "bcc", mention: true });
  assert.deepEqual({ ...C.pickFor("to", { alt: true }) }, { field: "to", mention: false });
  assert.deepEqual({ ...C.pickFor("cc", { alt: true, shift: true }) }, { field: "to", mention: false });
  assert.deepEqual({ ...C.pickFor("to", { alt: true, ctrl: true, shift: true }) }, { field: "bcc", mention: false });
  assert.equal(C.pickFor("to", { alt: true, ctrl: true }), null);
});
