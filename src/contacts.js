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

    // Match "Name <email>" format (with angle brackets)
    const bracketMatch = trimmed.match(/^"?([^"<]*)"?\s*<([^>]+@[^>]+)>$/);
    if (bracketMatch) {
      const email = bracketMatch[2].trim();
      const name = bracketMatch[1].trim();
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
    parseRecipient,
    parseVCard,
    matchesQuery,
    isBlocked
  });
})();
