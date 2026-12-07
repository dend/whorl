"use strict";
// A minimal stand-in for the Thunderbird WebExtension API, with just what
// background.js uses. Tests fill in the address books, the compose details
// and the stored settings, then talk to the background script through the
// runtime.onMessage listener it registers.

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function makeEvent() {
  const listeners = [];
  return {
    listeners,
    addListener: (fn) => listeners.push(fn),
    fire: (...args) => listeners.map((fn) => fn(...args))
  };
}

function vCard({ fn, emails = [] }) {
  return ["BEGIN:VCARD", "VERSION:4.0", fn === undefined ? null : `FN:${fn}`, ...emails.map((e) => `EMAIL:${e}`), "END:VCARD"]
    .filter((line) => line !== null)
    .join("\r\n");
}

function createFakeBrowser({ settings = {}, localContacts = [], remoteContacts = [], compose = {} } = {}) {
  const state = {
    stored: { ...settings },
    localContacts,
    remoteContacts,
    compose: { to: [], cc: [], bcc: [], ...compose },
    queries: [],
    lists: [],
    sentExternal: [],
    externalHandler: null
  };

  const browser = {
    storage: {
      local: {
        // Like storage.local.get: an object gives defaults, a key or a list
        // of keys returns only the stored ones among them
        get: async (keys) => {
          if (keys === null || keys === undefined) {
            return { ...state.stored };
          }
          if (typeof keys === "string" || Array.isArray(keys)) {
            return Object.fromEntries([].concat(keys).filter((key) => key in state.stored).map((key) => [key, state.stored[key]]));
          }
          return { ...keys, ...state.stored };
        },
        set: async (values) => Object.assign(state.stored, values),
        remove: async (keys) => [].concat(keys).forEach((key) => delete state.stored[key])
      },
      session: {
        get: async (defaults) => ({ ...defaults }),
        set: async () => {}
      },
      onChanged: makeEvent()
    },
    scripting: { compose: { registerScripts: async () => {} } },
    compose: {
      onBeforeSend: makeEvent(),
      getComposeDetails: async () => structuredClone(state.compose),
      setComposeDetails: async (tabId, details) => Object.assign(state.compose, details)
    },
    tabs: { sendMessage: async () => {} },
    runtime: {
      onStartup: makeEvent(),
      onMessage: makeEvent(),
      sendMessage: async (extensionId, message) => {
        state.sentExternal.push({ extensionId, message });
        if (!state.externalHandler) {
          throw new Error("Could not establish connection. Receiving end does not exist.");
        }
        return state.externalHandler(extensionId, message);
      }
    },
    addressBooks: {
      list: async () => [
        { id: "local", name: "Personal Address Book", remote: false },
        { id: "ldap", name: "Directory", remote: true }
      ],
      onCreated: makeEvent(),
      onUpdated: makeEvent(),
      onDeleted: makeEvent(),
      contacts: {
        onCreated: makeEvent(),
        onUpdated: makeEvent(),
        onDeleted: makeEvent(),
        // Like Thunderbird (checked in 153): without a searchString, query()
        // returns nothing, whatever the address books hold
        query: async (queryInfo) => {
          state.queries.push(queryInfo);
          if (!queryInfo.searchString) return [];
          const pool = [
            ...(queryInfo.includeLocal === false ? [] : state.localContacts),
            ...(queryInfo.includeRemote === false ? [] : state.remoteContacts)
          ];
          return pool.map((c) => ({ id: c.fn, vCard: vCard(c) }));
        },
        list: async (parentId) => {
          state.lists.push(parentId);
          if (parentId === "local") return state.localContacts.map((c) => ({ id: c.fn, vCard: vCard(c) }));
          throw new Error(`Cannot list address book ${parentId}`);
        }
      }
    }
  };

  return { browser, state };
}

/**
 * Load contacts.js and background.js into a fresh context with the fake API,
 * the way the background page loads them
 */
async function loadBackground(options) {
  const { browser, state } = createFakeBrowser(options);
  const context = vm.createContext({ browser, console, structuredClone });
  for (const file of ["contacts.js", "background.js"]) {
    const filename = path.join(__dirname, "..", "src", file);
    vm.runInContext(fs.readFileSync(filename, "utf8"), context, { filename });
  }
  // Let initialize() load the settings
  await new Promise((resolve) => setTimeout(resolve, 0));

  const send = async (message, tabId = 1) => {
    const results = browser.runtime.onMessage.fire(message, { tab: { id: tabId } });
    // Results cross from the script's realm: compare them as plain data
    return plain(await results[0]);
  };
  return { browser, state, send };
}

/**
 * Copy a value from the script's realm into plain data of this one, so that
 * assert.deepStrictEqual does not trip over the foreign prototypes
 */
function plain(value) {
  return JSON.parse(JSON.stringify(value ?? null));
}

module.exports = { loadBackground, plain };
