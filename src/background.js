// Contact helpers from contacts.js, loaded before this script
const {
  cleanHeaderText,
  formatRecipient,
  isValidAddress,
  isBlocked,
  matchesQuery,
  matchRank,
  parseRecipient,
  parseVCard
} = WhorlContacts;

// Default settings
const DEFAULT_SETTINGS = {
  customContacts: [],
  blocklist: [],
  maxResults: 10,
  autoAddRecipient: true,
  searchAddressBooks: true,
  searchRecipients: true,
  searchCustomContacts: true,
  triggerCharacter: "@"
};

// Cached settings
let settings = { ...DEFAULT_SETTINGS };

/**
 * Load settings from storage
 */
async function loadSettings() {
  try {
    const result = await browser.storage.local.get(DEFAULT_SETTINGS);
    settings = { ...DEFAULT_SETTINGS, ...result };
  } catch (e) {
    console.error("Error loading settings:", e);
  }
}

/**
 * Register compose scripts
 */
async function registerComposeScripts() {
  await browser.scripting.compose.registerScripts([
    {
      id: "whorl-compose",
      js: ["compose-script.js"],
      css: ["compose-styles.css"]
    }
  ]);
  console.log("Compose script registered successfully");
}

/**
 * Initialize the extension
 * Uses session storage to prevent duplicate initialization when the
 * background script is re-executed (e.g., when woken by a message)
 */
async function initialize() {
  const { initialized } = await browser.storage.session.get({ initialized: false });
  if (initialized) {
    return;
  }
  await browser.storage.session.set({ initialized: true });

  await loadSettings();
  await registerComposeScripts();
}

// Listen for settings changes
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local") {
    for (const key of Object.keys(changes)) {
      if (key in settings) {
        settings[key] = changes[key].newValue;
      }
    }
  }
});

// Let the compose window tidy up before the message is sent: close the dropdown
// and remove the cursor anchors after mentions
browser.compose.onBeforeSend.addListener(async (tab) => {
  try {
    await browser.tabs.sendMessage(tab.id, { type: "beforeSend" });
  } catch (e) {
    console.error("Error preparing message for sending:", e);
  }
});

// Register onStartup listener to ensure background script runs on Thunderbird startup
browser.runtime.onStartup.addListener(() => {});

// Initialize the extension
// This runs when: startup (via onStartup listener above), install/update, or dev reload
initialize();

// Handle messages from compose scripts and options page
browser.runtime.onMessage.addListener((message, sender) => {
  const tabId = sender.tab?.id;

  if (message.type === "getContacts") {
    if (!tabId) {
      console.error("No tab ID available from sender");
      return Promise.resolve([]);
    }
    return getContactsForCompose(tabId, message.query);
  }

  if (message.type === "ensureRecipientInTo") {
    if (!tabId) {
      console.error("No tab ID available from sender");
      return Promise.resolve();
    }
    // Check if auto-add is enabled
    if (!settings.autoAddRecipient) {
      return Promise.resolve();
    }
    return ensureRecipientInTo(tabId, message.email, message.name);
  }

  if (message.type === "getSettings") {
    return Promise.resolve({
      triggerCharacter: settings.triggerCharacter
    });
  }

  return false; // Not handling this message
});

/**
 * Ensure a recipient is in the To field
 * - If already in To, do nothing
 * - If in CC or BCC, move to To
 * - If not present, add to To
 */
async function ensureRecipientInTo(tabId, email, name) {
  try {
    const formattedRecipient = formatRecipient(name, email);
    if (!formattedRecipient) {
      console.error("Not adding a recipient with an unusable address:", email);
      return;
    }

    const details = await browser.compose.getComposeDetails(tabId);
    const emailLower = email.trim().toLowerCase();

    const inTo = (details.to || []).some((r) => {
      const parsed = parseRecipient(r);
      return parsed && parsed.email.toLowerCase() === emailLower;
    });

    if (inTo) {
      return;
    }

    const newCc = (details.cc || []).filter((r) => {
      const parsed = parseRecipient(r);
      return !parsed || parsed.email.toLowerCase() !== emailLower;
    });

    const newBcc = (details.bcc || []).filter((r) => {
      const parsed = parseRecipient(r);
      return !parsed || parsed.email.toLowerCase() !== emailLower;
    });

    const newTo = [...(details.to || []), formattedRecipient];

    await browser.compose.setComposeDetails(tabId, {
      to: newTo,
      cc: newCc,
      bcc: newBcc
    });
  } catch (e) {
    console.error("Error ensuring recipient in To:", e);
  }
}

// Name and address of every contact in the local address books (the ones
// Thunderbird keeps on disk, CardDAV ones included), one entry per address.
// Thunderbird's own search only looks at the first two addresses of a
// contact and does not ignore diacritics, so Whorl reads all local contacts
// once and searches them itself. The list is dropped whenever an address book
// or a contact changes, and read again on the next search.
let localContactsPromise = null;

function forgetLocalContacts() {
  localContactsPromise = null;
}

for (const event of [
  browser.addressBooks.onCreated,
  browser.addressBooks.onUpdated,
  browser.addressBooks.onDeleted,
  browser.addressBooks.contacts?.onCreated,
  browser.addressBooks.contacts?.onUpdated,
  browser.addressBooks.contacts?.onDeleted
]) {
  event?.addListener(forgetLocalContacts);
}

/**
 * Turn contact nodes into one {name, email} entry per usable address
 */
function entriesFromContactNodes(nodes) {
  const entries = [];
  for (const node of nodes || []) {
    const parsed = parseVCard(node.vCard);
    for (const email of parsed.emails) {
      if (isValidAddress(email)) {
        entries.push({ name: parsed.name, email });
      }
    }
  }
  return entries;
}

/**
 * Read every contact of every local address book. contacts.query() cannot do
 * this: without a searchString it returns nothing at all.
 */
async function readLocalContacts() {
  const books = (await browser.addressBooks.list()).filter((book) => !book.remote);
  const nodeLists = await Promise.all(
    books.map((book) =>
      browser.addressBooks.contacts.list(book.id).catch((e) => {
        console.error(`Error reading address book ${book.name}:`, e);
        return [];
      })
    )
  );
  return entriesFromContactNodes(nodeLists.flat());
}

/**
 * Get the entries of all local address books, reading them when needed
 */
function getLocalContacts() {
  if (!localContactsPromise) {
    const promise = readLocalContacts();
    // A failed read is not kept, the next search tries again
    promise.catch(() => {
      if (localContactsPromise === promise) {
        localContactsPromise = null;
      }
    });
    localContactsPromise = promise;
  }
  return localContactsPromise;
}

/**
 * Search the remote address books (LDAP directories). They cannot be listed,
 * only searched, so this asks Thunderbird on each query, and not at all for
 * an empty one.
 */
async function searchRemoteContacts(query) {
  if (!query.trim()) {
    return [];
  }
  const nodes = await browser.addressBooks.contacts.query({
    searchString: query,
    includeLocal: false
  });
  return entriesFromContactNodes(nodes);
}

// Recipient field priority used for sorting: to=0, cc=1, bcc=2, other=3
const OTHER_SOURCE = 3;

/**
 * Get contacts for autocomplete, merging recipients, address book, and custom contacts
 */
async function getContactsForCompose(tabId, query) {
  query = typeof query === "string" ? query : "";
  const contacts = new Map();

  // Add a candidate unless its address is already listed (the first source
  // to offer an address wins), it does not match, or it is blocked
  const addCandidate = (candidate, recipientField, recipientIndex) => {
    const email = cleanHeaderText(candidate.email);
    if (!isValidAddress(email)) return;

    const key = email.toLowerCase();
    if (contacts.has(key)) return;

    const contact = { name: cleanHeaderText(candidate.name), email };
    if (!matchesQuery(contact, query) || isBlocked(contact, settings.blocklist)) return;

    contacts.set(key, {
      ...contact,
      recipientField,
      recipientIndex,
      rank: matchRank(contact, query)
    });
  };

  // Add current recipients if enabled
  if (settings.searchRecipients) {
    try {
      const composeDetails = await browser.compose.getComposeDetails(tabId);
      const recipientFields = ["to", "cc", "bcc"];

      for (let fieldIndex = 0; fieldIndex < recipientFields.length; fieldIndex++) {
        const recipients = composeDetails[recipientFields[fieldIndex]] || [];
        for (let i = 0; i < recipients.length; i++) {
          const parsed = parseRecipient(recipients[i]);
          if (parsed) {
            addCandidate(parsed, fieldIndex, i);
          }
        }
      }
    } catch (e) {
      console.error("Error fetching compose details:", e);
    }
  }

  // Add address book contacts if enabled
  if (settings.searchAddressBooks) {
    try {
      for (const entry of await getLocalContacts()) {
        addCandidate(entry, OTHER_SOURCE, 0);
      }
    } catch (e) {
      console.error("Error reading address books:", e);
    }

    try {
      for (const entry of await searchRemoteContacts(query)) {
        addCandidate(entry, OTHER_SOURCE, 0);
      }
    } catch (e) {
      console.error("Error searching remote address books:", e);
    }
  }

  // Add custom contacts if enabled
  if (settings.searchCustomContacts) {
    for (const customContact of settings.customContacts) {
      addCandidate(customContact, OTHER_SOURCE, 0);
    }
  }

  const results = Array.from(contacts.values());

  // Sort: To first, then CC, then BCC, then others. Recipients keep their
  // order; other contacts come by how well they match, then by name.
  results.sort((a, b) => {
    if (a.recipientField !== b.recipientField) {
      return a.recipientField - b.recipientField;
    }
    if (a.recipientField < OTHER_SOURCE) {
      return a.recipientIndex - b.recipientIndex;
    }
    if (a.rank !== b.rank) {
      return a.rank - b.rank;
    }
    return (a.name || a.email).localeCompare(b.name || b.email, undefined, { sensitivity: "base" });
  });

  return results.slice(0, settings.maxResults).map(({ name, email }) => ({ name, email }));
}
