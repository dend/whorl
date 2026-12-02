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
   * Parse vCard string to extract name and emails
   */
  function parseVCard(vCard) {
    const result = { name: "", emails: [] };

    if (!vCard) return result;

    const lines = vCard.split(/\r?\n/);

    for (const line of lines) {
      if (line.startsWith("FN:")) {
        result.name = line.substring(3).trim();
      }

      if (line.startsWith("EMAIL")) {
        const colonIndex = line.indexOf(":");
        if (colonIndex !== -1) {
          const email = line.substring(colonIndex + 1).trim();
          if (email) {
            result.emails.push(email);
          }
        }
      }
    }

    return result;
  }

  /**
   * Check if contact matches the search query
   */
  function matchesQuery(contact, query) {
    if (!query) return true;

    const lowerQuery = query.toLowerCase();
    const name = (contact.name || "").toLowerCase();
    const email = (contact.email || "").toLowerCase();

    return name.includes(lowerQuery) || email.includes(lowerQuery);
  }

  /**
   * Check if a contact is blocked by any of the blocklist entries
   */
  function isBlocked(contact, blocklist) {
    const name = (contact.name || "").toLowerCase();
    const email = (contact.email || "").toLowerCase();

    for (const entry of blocklist) {
      const lowerEntry = entry.toLowerCase();
      if (name.includes(lowerEntry) || email.includes(lowerEntry)) {
        return true;
      }
    }
    return false;
  }

  return Object.freeze({
    cleanHeaderText,
    isValidAddress,
    formatRecipient,
    parseRecipient,
    parseVCard,
    matchesQuery,
    isBlocked
  });
})();
