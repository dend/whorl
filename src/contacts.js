/**
 * Whorl - contact helpers
 *
 * Pure functions shared by the background script and the unit tests: parsing
 * recipients and vCards, and matching contacts against the typed query. They
 * touch no extension API, so tests/ can load this file into a bare JavaScript
 * context. The background page loads it before background.js (see
 * manifest.json), which then finds it as the global WhorlContacts.
 */

// eslint-disable-next-line no-unused-vars
const WhorlContacts = (() => {
  "use strict";

  // A display name made of these characters can go into a header as it is;
  // anything else (a comma, a dot, quotes, brackets, @ ...) has to be quoted
  // (RFC 5322 atext plus spaces; non-ASCII is left to Thunderbird's encoder)
  const PLAIN_DISPLAY_NAME = /^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~ \u0080-\uFFFF]+$/;

  // Something that can stand between angle brackets as a single address
  const ADDRESS = /^[^\s<>"(),;:\\[\]]+@[^\s<>"(),;:\\[\]]+$/;

  /**
   * Remove characters that have no place in a single header value: line
   * breaks would let a name or address add header lines, the rest is noise
   */
  function cleanHeaderText(text) {
    return String(text ?? "")
      .replace(/[\u0000-\u001f\u007f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /**
   * Check that an email address can be used as one recipient
   */
  function isValidAddress(email) {
    return typeof email === "string" && ADDRESS.test(email);
  }

  /**
   * Format a recipient as "Name <email>" for the compose fields, quoting the
   * name when it would otherwise be read as something else. Without quotes,
   * "Novák, Jan <jan@example.com>" is two recipients, "Novák" and "Jan".
   * Returns null for an address that cannot be used.
   */
  function formatRecipient(name, email) {
    const address = cleanHeaderText(email);
    if (!isValidAddress(address)) {
      return null;
    }

    const displayName = cleanHeaderText(name);
    if (!displayName || displayName.toLowerCase() === address.toLowerCase()) {
      return address;
    }

    if (PLAIN_DISPLAY_NAME.test(displayName)) {
      return `${displayName} <${address}>`;
    }
    return `"${displayName.replace(/(["\\])/g, "\\$1")}" <${address}>`;
  }

  /**
   * Take the quotes off a display name, undoing backslash escapes
   */
  function unquoteDisplayName(name) {
    if (name.length >= 2 && name.startsWith('"') && name.endsWith('"')) {
      return name.slice(1, -1).replace(/\\(.)/g, "$1");
    }
    return name;
  }

  /**
   * Parse a recipient string into name and email
   * If no name is provided, uses the email as the name
   */
  function parseRecipient(recipient) {
    if (!recipient) return null;

    if (typeof recipient === "object") {
      const email = recipient.email || "";
      return {
        name: recipient.name || email,
        email: email
      };
    }

    const trimmed = recipient.trim();

    // Check for bare email address (no angle brackets, no quotes)
    if (/^[^\s<>"]+@[^\s<>"]+$/.test(trimmed)) {
      return {
        name: trimmed,
        email: trimmed
      };
    }

    // Match "Name <email>", where the name may be quoted and contain anything
    const bracketMatch = trimmed.match(/^(.*?)\s*<([^<>\s]+@[^<>\s]+)>$/s);
    if (bracketMatch) {
      const email = bracketMatch[2];
      const name = unquoteDisplayName(bracketMatch[1].trim()).trim();
      return {
        name: name || email,
        email: email
      };
    }

    return null;
  }

  /**
   * Split a string at a separator, skipping separators inside double quotes
   * (vCard parameter values may be quoted) and, when asked, separators
   * escaped with a backslash (vCard structured values)
   */
  function splitOutside(text, separator, { quotes = false, escapes = false } = {}) {
    const parts = [];
    let current = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (escapes && ch === "\\" && i + 1 < text.length) {
        current += ch + text[i + 1];
        i++;
      } else if (quotes && ch === '"') {
        quoted = !quoted;
        current += ch;
      } else if (ch === separator && !quoted) {
        parts.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
    parts.push(current);
    return parts;
  }

  /**
   * Undo vCard text escaping: a backslash before a comma, a semicolon or
   * another backslash; an escaped line break becomes a space
   */
  function unescapeVCardText(text) {
    return text.replace(/\\(.)/g, (_, ch) => (ch === "n" || ch === "N" ? " " : ch));
  }

  /**
   * Split vCard text into properties: unfold continuation lines, then take
   * each line apart into its name (without a group prefix such as "item1."),
   * its parameters and its raw value
   */
  function parseVCardProperties(vCard) {
    const unfolded = String(vCard).replace(/\r?\n[ \t]/g, "");
    const properties = [];

    for (const line of unfolded.split(/\r?\n/)) {
      const [head, ...rest] = splitOutside(line, ":", { quotes: true });
      if (!rest.length) continue;

      const [nameWithGroup, ...params] = splitOutside(head, ";", { quotes: true });
      const name = nameWithGroup.split(".").pop().trim().toUpperCase();
      if (!name) continue;

      properties.push({ name, params, value: rest.join(":") });
    }
    return properties;
  }

  /**
   * Parse vCard string to extract the display name and all email addresses.
   * The name is FN, or else made from N (given, additional and family names),
   * or else ORG.
   */
  function parseVCard(vCard) {
    const result = { name: "", emails: [] };

    if (!vCard) return result;

    let fn = "";
    let structuredName = "";
    let org = "";
    const seen = new Set();

    for (const { name, value } of parseVCardProperties(vCard)) {
      if (name === "FN" && !fn) {
        fn = cleanHeaderText(unescapeVCardText(value));
      } else if (name === "N" && !structuredName) {
        const [family = "", given = "", additional = ""] = splitOutside(value, ";", { escapes: true })
          .map((part) => splitOutside(part, ",", { escapes: true }).map(unescapeVCardText).join(" "));
        structuredName = cleanHeaderText([given, additional, family].join(" "));
      } else if (name === "ORG" && !org) {
        org = cleanHeaderText(unescapeVCardText(splitOutside(value, ";", { escapes: true })[0]));
      } else if (name === "EMAIL") {
        const email = cleanHeaderText(unescapeVCardText(value)).replace(/^mailto:/i, "");
        const key = email.toLowerCase();
        if (email && !seen.has(key)) {
          seen.add(key);
          result.emails.push(email);
        }
      }
    }

    result.name = fn || structuredName || org;
    return result;
  }

  /**
   * Fold text for searching: lower case, without diacritics, so that "novak"
   * finds "Novák" (people often type names without accents)
   */
  function normalizeForSearch(text) {
    return String(text ?? "")
      .normalize("NFD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase();
  }

  /**
   * Split a query into normalised search terms
   */
  function queryTerms(query) {
    return normalizeForSearch(query).split(/\s+/).filter(Boolean);
  }

  /**
   * Check if contact matches the search query: every term of the query has to
   * occur in the name or in the address ("jan nov" finds "Jan Novák")
   */
  function matchesQuery(contact, query) {
    const terms = queryTerms(query);
    if (!terms.length) return true;

    const haystack = `${normalizeForSearch(contact.name)}\n${normalizeForSearch(contact.email)}`;
    return terms.every((term) => haystack.includes(term));
  }

  /**
   * Rank a matching contact: 0 when every term starts a word of the name or
   * of the address, 1 when some term only matches inside a word. Typing "nov"
   * then lists "Jan Novák" before "Ivan Ivanov".
   */
  function matchRank(contact, query) {
    const terms = queryTerms(query);
    const words = `${normalizeForSearch(contact.name)} ${normalizeForSearch(contact.email)}`
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
    return terms.every((term) => words.some((word) => word.startsWith(term))) ? 0 : 1;
  }

  /**
   * Check if a contact is blocked by any of the blocklist entries (substring
   * of the name or the address, ignoring case and diacritics)
   */
  function isBlocked(contact, blocklist) {
    const name = normalizeForSearch(contact.name);
    const email = normalizeForSearch(contact.email);

    for (const entry of blocklist) {
      const normalizedEntry = normalizeForSearch(entry).trim();
      if (!normalizedEntry) continue;
      if (name.includes(normalizedEntry) || email.includes(normalizedEntry)) {
        return true;
      }
    }
    return false;
  }

  // Where a mentioned contact goes: the To field, the Cc field, or nowhere
  const RECIPIENT_FIELDS = Object.freeze(["to", "cc", "none"]);

  /**
   * Validate a stored recipient field setting, falling back to To
   */
  function resolveRecipientField(value) {
    return RECIPIENT_FIELDS.includes(value) ? value : "to";
  }

  /**
   * What each Enter shortcut does with the picked contact, given the default
   * field from the settings: Enter does the default, Shift+Enter and
   * Ctrl+Enter the other two of To, Cc and mention-only ("none"), in that
   * order, and Ctrl+Shift+Enter adds to Bcc. With the default To, that is
   * Cc for Shift+Enter and mention-only for Ctrl+Enter.
   */
  function shortcutActions(defaultField) {
    const first = resolveRecipientField(defaultField);
    const [second, third] = RECIPIENT_FIELDS.filter((field) => field !== first);
    return Object.freeze({ plain: first, shift: second, ctrl: third, ctrlShift: "bcc" });
  }

  /**
   * The modifiers that pick a contact for the given field: {shift, ctrl}
   */
  function shortcutFor(defaultField, field) {
    const actions = shortcutActions(defaultField);
    if (field === actions.plain) return { shift: false, ctrl: false };
    if (field === actions.shift) return { shift: true, ctrl: false };
    if (field === actions.ctrl) return { shift: false, ctrl: true };
    return { shift: true, ctrl: true };
  }

  /**
   * What a key or click with these modifiers does with the picked contact:
   * {field, mention}. Alt adds the contact to To, Cc or Bcc without
   * mentioning it; Alt with the mention-only shortcut would do nothing at
   * all, so it gives null.
   */
  function pickFor(defaultField, { shift = false, ctrl = false, alt = false } = {}) {
    const actions = shortcutActions(defaultField);
    const field = ctrl
      ? (shift ? actions.ctrlShift : actions.ctrl)
      : (shift ? actions.shift : actions.plain);
    if (alt && field === "none") {
      return null;
    }
    return { field, mention: !alt };
  }

  return Object.freeze({
    cleanHeaderText,
    isValidAddress,
    formatRecipient,
    parseRecipient,
    parseVCard,
    normalizeForSearch,
    queryTerms,
    matchesQuery,
    matchRank,
    isBlocked,
    RECIPIENT_FIELDS,
    resolveRecipientField,
    shortcutActions,
    shortcutFor,
    pickFor
  });
})();
