// Contact helpers from contacts.js, loaded before this script
const {
  cleanHeaderText,
  formatRecipient,
  isValidAddress,
  isBlocked,
  matchesQuery,
  matchRank,
  parseRecipient,
  parseVCard,
  queryTerms,
  resolveRecipientField
} = WhorlContacts;

// Default settings
const DEFAULT_SETTINGS = {
  customContacts: [],
  blocklist: [],
  maxResults: 10,
  // Where mentioned contacts are added: "to", "cc" or "none"
  addRecipientTo: "to",
  searchAddressBooks: true,
  searchRecipients: true,
  searchCustomContacts: true,
  searchCardBook: true,
  triggerCharacter: "@"
};

// Cached settings
let settings = { ...DEFAULT_SETTINGS };

/**
 * Carry over the setting of Whorl 1.0.x, a checkbox that turned adding
 * mentioned contacts to To on or off, into addRecipientTo, then drop it
 */
async function migrateSettings() {
  const stored = await browser.storage.local.get(["autoAddRecipient", "addRecipientTo"]);
  if (!("autoAddRecipient" in stored)) {
    return;
  }
  if (!("addRecipientTo" in stored)) {
    await browser.storage.local.set({ addRecipientTo: stored.autoAddRecipient === false ? "none" : "to" });
  }
  await browser.storage.local.remove("autoAddRecipient");
}

/**
 * Load settings from storage
 */
async function loadSettings() {
  try {
    await migrateSettings();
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

  if (message.type === "addMentionedRecipient") {
    if (!tabId) {
      console.error("No tab ID available from sender");
      return Promise.resolve();
    }
    // The compose window picks the field: the default from the settings, or
    // what was chosen in the dropdown
    if (message.field === "to" || message.field === "cc") {
      return addMentionedRecipient(tabId, message.email, message.name, message.field);
    }
    return Promise.resolve();
  }

  if (message.type === "getSettings") {
    return Promise.resolve({
      triggerCharacter: settings.triggerCharacter,
      addRecipientTo: resolveRecipientField(settings.addRecipientTo)
    });
  }

  return false; // Not handling this message
});

/**
 * Make sure a mentioned contact is among the recipients, in the given field
 * ("to" or "cc"):
 * - To: if already in To, do nothing; if in Cc or Bcc, move to To; otherwise
 *   add to To
 * - Cc: if already in To or Cc, do nothing (a mention never demotes someone
 *   from To); if in Bcc, move to Cc, since the mention shows them anyway;
 *   otherwise add to Cc
 */
async function addMentionedRecipient(tabId, email, name, field) {
  try {
    const formattedRecipient = formatRecipient(name, email);
    if (!formattedRecipient) {
      console.error("Not adding a recipient with an unusable address:", email);
      return;
    }

    const details = await browser.compose.getComposeDetails(tabId);
    const emailLower = String(email).trim().toLowerCase();

    const isThisAddress = (r) => {
      const parsed = parseRecipient(r);
      return Boolean(parsed) && parsed.email.toLowerCase() === emailLower;
    };

    const to = details.to || [];
    const cc = details.cc || [];
    const bcc = details.bcc || [];

    // Fields where the address may stay, and fields it has to leave
    const keepIn = field === "to" ? [to] : [to, cc];
    if (keepIn.some((recipients) => recipients.some(isThisAddress))) {
      return;
    }

    const update = {
      cc: cc.filter((r) => !isThisAddress(r)),
      bcc: bcc.filter((r) => !isThisAddress(r))
    };
    update[field] = [...(field === "to" ? to : update.cc), formattedRecipient];

    await browser.compose.setComposeDetails(tabId, update);
  } catch (e) {
    console.error(`Error adding recipient to ${field}:`, e);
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

// CardBook (https://addons.thunderbird.net/thunderbird/addon/cardbook/) keeps
// its contacts in its own storage, not in Thunderbird's address books, so the
// addressBooks API does not see them. It answers searches from other add-ons
// through runtime.onMessageExternal; "simpleMailRedirection.contacts" is the
// search it offers to the Simple Mail Redirection add-on, and returns
// CardBook's card objects.
const CARDBOOK_ID = "cardbook@vigneau.philippe";

/**
 * Turn CardBook cards into {name, email} entries, one per address. The cards
 * come from another add-on, so nothing about their shape is taken for granted.
 */
function entriesFromCardBookCards(cards) {
  const entries = [];
  if (!Array.isArray(cards)) return entries;

  const text = (value) => (typeof value === "string" ? value : "");

  for (const card of cards) {
    if (!card || typeof card !== "object" || card.isAList) continue;

    const name =
      cleanHeaderText(text(card.fn)) ||
      cleanHeaderText(`${text(card.firstname)} ${text(card.lastname)}`);

    // card.email holds every address as [[value], [params], group, ...];
    // card.emails holds only the preferred ones, as strings
    const emails = [];
    for (const entry of Array.isArray(card.email) ? card.email : []) {
      if (Array.isArray(entry) && Array.isArray(entry[0])) {
        emails.push(text(entry[0][0]));
      }
    }
    for (const email of Array.isArray(card.emails) ? card.emails : []) {
      emails.push(text(email));
    }

    for (const email of emails) {
      const address = cleanHeaderText(email);
      if (isValidAddress(address)) {
        entries.push({ name, email: address });
      }
    }
  }
  return entries;
}

/**
 * Search CardBook, if it is installed. CardBook matches one string against
 * its own search index, so it gets the longest word of the query and Whorl
 * applies the other words itself. Nothing is asked for an empty query: that
 * would copy every card, photos included.
 */
async function searchCardBook(query) {
  const terms = queryTerms(query);
  if (!terms.length) {
    return [];
  }
  const longest = terms.reduce((a, b) => (b.length > a.length ? b : a));

  let cards;
  try {
    cards = await browser.runtime.sendMessage(CARDBOOK_ID, {
      query: "simpleMailRedirection.contacts",
      search: longest
    });
  } catch (e) {
    // CardBook is not installed or not running
    return [];
  }
  return entriesFromCardBookCards(cards);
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

  // Add CardBook contacts if enabled
  if (settings.searchCardBook) {
    try {
      for (const entry of await searchCardBook(query)) {
        addCandidate(entry, OTHER_SOURCE, 0);
      }
    } catch (e) {
      console.error("Error searching CardBook:", e);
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
