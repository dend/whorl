/**
 * Thunderbird @Mention - Compose Script
 * Handles autocomplete dropdown and mention insertion in compose window
 */

(function () {
  "use strict";

  // Dropdown styles, applied inside its shadow root (page styles don't reach it)
  const DROPDOWN_STYLES = `
    :host {
      all: initial;
    }

    .at-mention-dropdown {
      position: fixed;
      z-index: 2147483647;
      background: #ffffff;
      border: 1px solid #cccccc;
      border-radius: 4px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
      min-width: 340px;
      max-width: 420px;
      display: flex;
      flex-direction: column;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
    }

    .at-mention-list {
      max-height: 260px;
      overflow-y: auto;
    }

    .at-mention-footer {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 6px 8px;
      border-top: 1px solid #e0e0e0;
      font-size: 11px;
      color: #666666;
      cursor: default;
      user-select: none;
    }

    .at-mention-actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
    }

    .at-mention-action {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font: inherit;
      padding: 3px 6px;
      border: 1px solid #cccccc;
      border-radius: 3px;
      background: transparent;
      color: #1a1a1a;
      cursor: pointer;
      text-align: left;
    }

    .at-mention-action:hover {
      background: #e8f0fe;
    }

    .at-mention-action.focused {
      background: #e8f0fe;
      outline: 2px solid #1a73e8;
      outline-offset: -1px;
    }

    .at-mention-action.default {
      font-weight: 600;
    }

    .at-mention-action[aria-disabled="true"] {
      opacity: 0.4;
      cursor: default;
    }

    .at-mention-action[aria-disabled="true"]:hover {
      background: transparent;
    }

    .at-mention-key {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 10px;
      color: #666666;
      white-space: nowrap;
    }

    .at-mention-alt .at-mention-key,
    .at-mention-alt .at-mention-title {
      color: #b35c00;
    }

    .at-mention-title {
      white-space: nowrap;
    }

    .at-mention-item {
      padding: 8px 12px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 2px;
      border-bottom: 1px solid #f0f0f0;
    }

    .at-mention-item:last-child {
      border-bottom: none;
    }

    /* No :hover here: the pointer often rests over the list, and a second
       highlighted row would hide which one the arrow keys picked */
    .at-mention-item.selected {
      background-color: #e8f0fe;
    }

    .at-mention-item-name {
      font-weight: 500;
      color: #1a1a1a;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .at-mention-item-email {
      font-size: 11px;
      color: #666666;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    @media (prefers-color-scheme: dark) {
      .at-mention-dropdown {
        background: #2d2d2d;
        border-color: #4a4a4a;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
      }

      .at-mention-item {
        border-bottom-color: #3d3d3d;
      }

      .at-mention-item.selected {
        background-color: #3d4f6f;
      }

      .at-mention-item-name {
        color: #e8e8e8;
      }

      .at-mention-item-email {
        color: #a0a0a0;
      }

      .at-mention-footer {
        border-top-color: #3d3d3d;
        color: #a0a0a0;
      }

      .at-mention-action {
        border-color: #4a4a4a;
        color: #e8e8e8;
      }

      .at-mention-action:hover,
      .at-mention-action.focused {
        background: #3d4f6f;
      }

      .at-mention-action.focused {
        outline-color: #5b8fd9;
      }

      .at-mention-key {
        color: #a0a0a0;
      }

      .at-mention-alt .at-mention-key,
      .at-mention-alt .at-mention-title {
        color: #f0a050;
      }
    }
  `;

  // Class for mention links. Gecko's plain-text conversion leaves out the URL of
  // links whose class starts with "moz-txt" (Thunderbird's own generated links).
  const MENTION_LINK_CLASS = "moz-txt-link-abbreviated";

  // What picking a contact can do, as the dropdown footer names it
  const ACTION_LABELS = { to: "To", cc: "Cc", none: "Mention only", bcc: "Bcc" };

  // Shortcuts are written the way the platform writes them. On macOS, Command
  // takes the place of Ctrl, as it does in Thunderbird's own shortcuts.
  const IS_MAC = /^Mac/.test(navigator.platform);
  const KEY_NAMES = IS_MAC
    ? { ctrl: "\u2318", shift: "\u21E7", alt: "\u2325", enter: "\u21A9", join: "" }
    : { ctrl: "Ctrl", shift: "Shift", alt: "Alt", enter: "Enter", join: "+" };

  const { pickFor, shortcutActions, shortcutFor } = WhorlContacts;

  // State
  let dropdownHost = null;
  let dropdown = null;
  let list = null;
  let footer = null;
  let footerTitle = null;
  let footerButtons = {};
  let hint = null;
  // What Enter does, from the settings: "to", "cc" or "none"
  let defaultField = "to";
  // Whether Alt is held: picking then only adds the recipient
  let altHeld = false;
  // The action chosen with the keyboard at the bottom of the list (an index
  // into actionOrder()), or -1 while the arrow keys move through the contacts
  let actionIndex = -1;
  let selectedIndex = -1;
  // Whether the last mousemove really moved the pointer. Gecko also sends
  // mouse events when the list opens or re-renders under a pointer at rest;
  // those must not take the selection away from the arrow keys.
  let pointerMoved = false;
  let lastPointer = null;
  let currentContacts = [];
  let currentQuery = "";
  let atTriggerRange = null;
  let triggerCharacter = "@";

  /**
   * Initialize the mention system
   */
  async function init() {
    await loadSettings();
    removeStaleDropdowns();
    document.addEventListener("input", handleInput);
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("keyup", handleKeyUp, true);
    document.addEventListener("mousemove", trackPointer, true);
    window.addEventListener("blur", () => setAltHeld(false));
    document.addEventListener("click", handleDocumentClick);
    browser.runtime.onMessage.addListener(handleMessage);
    createDropdown();
  }

  /**
   * Handle messages from the background script
   */
  function handleMessage(message) {
    if (message.type === "beforeSend") {
      hideDropdown();
      prepareMentionsForSending();
      return Promise.resolve();
    }
    return false;
  }

  /**
   * Load settings from background script
   */
  async function loadSettings() {
    try {
      const settings = await browser.runtime.sendMessage({ type: "getSettings" });
      if (settings && settings.triggerCharacter) {
        triggerCharacter = settings.triggerCharacter;
      }
      if (settings && settings.addRecipientTo) {
        defaultField = shortcutActions(settings.addRecipientTo).plain;
      }
    } catch (e) {
      console.error("Error loading settings:", e);
    }
  }

  /**
   * Create the autocomplete dropdown. The compose body is the message itself,
   * so the dropdown lives in a closed shadow root, whose contents are never
   * part of the message, and its empty host element is only attached to the
   * document while the dropdown is open.
   */
  function createDropdown() {
    dropdownHost = document.createElement("div");
    dropdownHost.className = "at-mention-dropdown-host";
    dropdownHost.contentEditable = "false";

    const shadow = dropdownHost.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = DROPDOWN_STYLES;
    dropdown = document.createElement("div");
    dropdown.className = "at-mention-dropdown";

    list = document.createElement("div");
    list.className = "at-mention-list";

    footer = document.createElement("div");
    footer.className = "at-mention-footer";
    footerTitle = document.createElement("span");
    footerTitle.className = "at-mention-title";
    const actions = document.createElement("div");
    actions.className = "at-mention-actions";
    hint = document.createElement("span");
    hint.className = "at-mention-hint";

    footerButtons = {};
    for (const field of Object.keys(ACTION_LABELS)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "at-mention-action";
      const label = document.createElement("span");
      label.textContent = ACTION_LABELS[field];
      const key = document.createElement("kbd");
      key.className = "at-mention-key";
      button.append(label, key);
      // mousedown, with the default prevented, keeps the caret in the message
      button.addEventListener("mousedown", (e) => {
        e.preventDefault();
        if (e.button !== 0 || (e.altKey && field === "none")) return;
        selectContact(selectedIndex, { field, mention: !e.altKey });
      });
      footerButtons[field] = button;
    }

    footer.append(footerTitle, actions, hint);
    dropdown.append(list, footer);
    shadow.append(style, dropdown);
    updateFooter();
  }

  /**
   * The text of a shortcut, such as "Ctrl+Shift+Enter"
   */
  function shortcutText({ shift, ctrl }, alt) {
    const keys = [];
    if (alt) keys.push(KEY_NAMES.alt);
    if (ctrl) keys.push(KEY_NAMES.ctrl);
    if (shift) keys.push(KEY_NAMES.shift);
    keys.push(KEY_NAMES.enter);
    return keys.join(KEY_NAMES.join);
  }

  /**
   * Lay the footer out for the default field and the state of Alt: the
   * actions in shortcut order (Enter, Shift+Enter, Ctrl+Enter,
   * Ctrl+Shift+Enter), each with its shortcut; with Alt held, the shortcuts
   * carry Alt and only add the recipient, so mention-only is off
   */
  function updateFooter() {
    const order = actionOrder();
    const actions = footer.querySelector(".at-mention-actions");
    actions.replaceChildren(...order.map((f) => footerButtons[f]));
    for (const [field, button] of Object.entries(footerButtons)) {
      const off = altHeld && field === "none";
      button.classList.toggle("default", field === defaultField);
      button.classList.toggle("focused", order.indexOf(field) === actionIndex);
      button.setAttribute("aria-disabled", String(off));
      const key = shortcutText(shortcutFor(defaultField, field), altHeld);
      button.querySelector(".at-mention-key").textContent = off ? "" : key;
      button.title = field === "none"
        ? `Mention without adding a recipient (${key})`
        : altHeld
          ? `Add to ${ACTION_LABELS[field]} without a mention (${key})`
          : `Mention and add to ${ACTION_LABELS[field]} (${key}; with ${KEY_NAMES.alt}: no mention)`;
    }
    footer.classList.toggle("at-mention-alt", altHeld);
    footerTitle.textContent = altHeld ? "Add to recipients, no mention:" : "Mention and add to:";
    const altHint = altHeld
      ? `Release ${KEY_NAMES.alt} to mention as well`
      : `Hold ${KEY_NAMES.alt}: no mention`;
    hint.textContent = actionIndex < 0
      ? `Tab: choose an action \u00B7 ${altHint}`
      : `Arrows, ${KEY_NAMES.enter}: choose, do \u00B7 Tab: back \u00B7 ${altHint}`;
  }

  /**
   * The actions at the bottom of the list, in shortcut order (Enter,
   * Shift+Enter, Ctrl+Enter, Ctrl+Shift+Enter), laid out two per row
   */
  function actionOrder() {
    const order = shortcutActions(defaultField);
    return [order.plain, order.shift, order.ctrl, order.ctrlShift];
  }

  /**
   * Move the keyboard choice to an action, or back to the contacts with -1
   */
  function setActionIndex(index) {
    actionIndex = index;
    updateFooter();
  }

  /**
   * Arrow keys among the actions, two per row. They stop at the edges: only
   * Tab and Shift+Tab go back to the contacts, so holding an arrow key
   * cannot leave the actions by accident.
   */
  function moveAmongActions(key) {
    const i = actionIndex;
    if (key === "ArrowLeft" && i % 2 === 1) setActionIndex(i - 1);
    if (key === "ArrowRight" && i % 2 === 0) setActionIndex(i + 1);
    if (key === "ArrowDown" && i < 2) setActionIndex(i + 2);
    if (key === "ArrowUp" && i >= 2) setActionIndex(i - 2);
  }

  /**
   * Follow the Alt key while the dropdown is open
   */
  function setAltHeld(held) {
    if (held !== altHeld) {
      altHeld = held;
      updateFooter();
    }
  }

  /**
   * The modifiers of a key or mouse event, with Command as Ctrl on macOS
   */
  function modifiers(event) {
    return {
      shift: event.shiftKey,
      ctrl: IS_MAC ? event.metaKey : event.ctrlKey,
      alt: event.altKey
    };
  }

  /**
   * Remove dropdowns left in the body by older versions, which kept a hidden
   * one there that was sent with the message (so it turns up in drafts and in
   * quoted replies and forwards)
   */
  function removeStaleDropdowns() {
    document.querySelectorAll(".at-mention-dropdown, .at-mention-dropdown-host").forEach((el) => {
      if (el !== dropdownHost) {
        el.remove();
      }
    });
  }

  /**
   * Handle input events to detect @ trigger
   */
  function handleInput(event) {
    const atInfo = findAtTrigger();

    if (atInfo) {
      currentQuery = atInfo.query;
      atTriggerRange = atInfo.range;
      fetchAndShowContacts(atInfo.query);
    } else {
      hideDropdown();
    }
  }

  /**
   * Find trigger character before cursor and extract query
   */
  function findAtTrigger() {
    const selection = window.getSelection();
    if (!selection.rangeCount) return null;

    const range = selection.getRangeAt(0);
    if (!range.collapsed) return null;

    let node = range.startContainer;
    let offset = range.startOffset;

    if (node.nodeType !== Node.TEXT_NODE) {
      const textNode = findPreviousTextNode(node, offset);
      if (textNode) {
        node = textNode;
        offset = textNode.textContent.length;
      } else {
        return null;
      }
    }

    const text = node.textContent.substring(0, offset);

    let atIndex = -1;
    for (let i = text.length - 1; i >= 0; i--) {
      if (text[i] === triggerCharacter) {
        if (i === 0 || /\s/.test(text[i - 1])) {
          atIndex = i;
          break;
        } else {
          break;
        }
      }
    }

    if (atIndex === -1) return null;

    const query = text.substring(atIndex + 1);

    if (query.length > 50) return null;

    const triggerRange = document.createRange();
    triggerRange.setStart(node, atIndex);
    triggerRange.setEnd(node, offset);

    return { query, range: triggerRange };
  }

  /**
   * Search backwards from cursor position to find the nearest text node
   */
  function findPreviousTextNode(parentNode, offset) {
    for (let i = offset - 1; i >= 0; i--) {
      const child = parentNode.childNodes[i];
      if (child.nodeType === Node.TEXT_NODE) {
        return child;
      }
      if (child.nodeType === Node.ELEMENT_NODE) {
        const textNode = getLastTextNode(child);
        if (textNode) {
          return textNode;
        }
      }
    }
    return null;
  }

  /**
   * Get the last text node descendant of an element
   */
  function getLastTextNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return node;
    }
    for (let i = node.childNodes.length - 1; i >= 0; i--) {
      const result = getLastTextNode(node.childNodes[i]);
      if (result) {
        return result;
      }
    }
    return null;
  }

  /**
   * Fetch contacts from background script and show dropdown
   */
  async function fetchAndShowContacts(query) {
    try {
      const contacts = await browser.runtime.sendMessage({
        type: "getContacts",
        query: query
      });

      currentContacts = contacts || [];
      showDropdown(currentContacts);
    } catch (e) {
      console.error("Error fetching contacts:", e);
      hideDropdown();
    }
  }

  /**
   * Show the dropdown with contacts
   */
  function showDropdown(contacts) {
    if (contacts.length === 0) {
      hideDropdown();
      return;
    }

    list.replaceChildren();
    contacts.forEach((contact, index) => {
      const item = document.createElement("div");
      item.className = "at-mention-item";
      if (index === selectedIndex) {
        item.classList.add("selected");
      }

      const nameSpan = document.createElement("span");
      nameSpan.className = "at-mention-item-name";
      nameSpan.textContent = contact.name || contact.email;

      const emailSpan = document.createElement("span");
      emailSpan.className = "at-mention-item-email";
      emailSpan.textContent = contact.email;

      item.appendChild(nameSpan);
      if (contact.name) {
        item.appendChild(emailSpan);
      }

      item.addEventListener("mousedown", (e) => {
        e.preventDefault();
        if (e.button !== 0) return;
        const pick = pickFor(defaultField, modifiers(e));
        if (pick) {
          selectContact(index, pick);
        }
      });

      item.addEventListener("mousemove", () => {
        if (pointerMoved && selectedIndex !== index) {
          selectedIndex = index;
          updateSelectedItem();
        }
      });

      list.appendChild(item);
    });

    if (!dropdownHost.isConnected) {
      removeStaleDropdowns();
      document.body.appendChild(dropdownHost);
    }
    positionDropdown();
    selectedIndex = 0;
    updateSelectedItem();
    if (actionIndex !== -1) {
      setActionIndex(-1);
    }
  }

  /**
   * Position dropdown near the @ trigger
   */
  function positionDropdown() {
    if (!atTriggerRange) return;

    const rect = atTriggerRange.getBoundingClientRect();

    let top = rect.bottom + 2;
    let left = rect.left;

    if (rect.width === 0 && rect.height === 0) {
      const selection = window.getSelection();
      if (selection.rangeCount > 0) {
        const cursorRect = selection.getRangeAt(0).getBoundingClientRect();
        if (cursorRect.width > 0 || cursorRect.height > 0) {
          top = cursorRect.bottom + 2;
          left = cursorRect.left;
        } else {
          top = 50;
          left = 20;
        }
      }
    }

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    if (left < 10) {
      left = 10;
    }

    // The dropdown is in the document by now, so it can be measured
    const { width, height } = dropdown.getBoundingClientRect();

    if (left + width + 10 > viewportWidth) {
      left = Math.max(10, viewportWidth - width - 10);
    }

    if (top + height > viewportHeight) {
      top = Math.max(10, rect.top - height - 10);
    }

    if (top < 10) {
      top = 10;
    }

    dropdown.style.top = `${top}px`;
    dropdown.style.left = `${left}px`;
  }

  /**
   * Hide the dropdown by taking it out of the message body
   */
  function hideDropdown() {
    list.replaceChildren();
    dropdownHost.remove();
    actionIndex = -1;
    altHeld = false;
    updateFooter();
    selectedIndex = -1;
    currentContacts = [];
    currentQuery = "";
    atTriggerRange = null;
  }

  /**
   * Note whether a mousemove changed the pointer position (runs before the
   * list items' own handlers, as a capturing listener on the document)
   */
  function trackPointer(event) {
    pointerMoved = !lastPointer ||
      lastPointer.x !== event.screenX || lastPointer.y !== event.screenY;
    lastPointer = { x: event.screenX, y: event.screenY };
  }

  /**
   * Update visual selection in dropdown
   */
  function updateSelectedItem() {
    const items = list.querySelectorAll(".at-mention-item");
    items.forEach((item, index) => {
      item.classList.toggle("selected", index === selectedIndex);
    });
  }

  /**
   * Handle keyboard navigation and selection
   */
  function handleKeyDown(event) {
    if (event.key === "Backspace") {
      if (handleMentionBackspace()) {
        event.preventDefault();
        return;
      }
    }

    if (!dropdownHost.isConnected) return;

    setAltHeld(event.altKey);

    if (actionIndex >= 0) {
      handleActionKey(event);
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        selectedIndex = Math.min(selectedIndex + 1, currentContacts.length - 1);
        updateSelectedItem();
        scrollSelectedIntoView();
        break;

      case "ArrowUp":
        event.preventDefault();
        selectedIndex = Math.max(selectedIndex - 1, 0);
        updateSelectedItem();
        scrollSelectedIntoView();
        break;

      case "Enter":
        if (selectedIndex >= 0 && currentContacts.length > 0) {
          // Ctrl+Enter and Ctrl+Shift+Enter send the message in Thunderbird:
          // the key must not get past the dropdown
          event.preventDefault();
          event.stopPropagation();
          const pick = pickFor(defaultField, modifiers(event));
          if (pick) {
            selectContact(selectedIndex, pick);
          }
        }
        break;

      case "Tab":
        // Tab and Shift+Tab switch between the contacts and the actions:
        // with only two places to go, both directions lead to the other one
        event.preventDefault();
        event.stopPropagation();
        if (selectedIndex >= 0) {
          setActionIndex(0);
        }
        break;

      case "Escape":
        event.preventDefault();
        hideDropdown();
        break;
    }
  }

  /**
   * Keys while an action at the bottom of the list is chosen: the arrows move
   * among the actions, Enter does the chosen one for the selected contact
   * (with Alt, without the mention), Tab or Shift+Tab goes back to the
   * contacts
   */
  function handleActionKey(event) {
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowRight":
      case "ArrowUp":
      case "ArrowDown":
        event.preventDefault();
        moveAmongActions(event.key);
        break;

      case "Tab":
        event.preventDefault();
        event.stopPropagation();
        setActionIndex(-1);
        break;

      case "Enter": {
        // Never let Enter through: with Ctrl it sends the message
        event.preventDefault();
        event.stopPropagation();
        const field = actionOrder()[actionIndex];
        if (!(event.altKey && field === "none")) {
          selectContact(selectedIndex, { field, mention: !event.altKey });
        }
        break;
      }

      case "Escape":
        event.preventDefault();
        hideDropdown();
        break;
    }
  }

  /**
   * Follow the release of Alt. Releasing Alt on its own would also move the
   * focus to the menu bar, away from the message, so that is held back while
   * the dropdown is open.
   */
  function handleKeyUp(event) {
    if (!dropdownHost.isConnected) return;
    if (event.key === "Alt") {
      event.preventDefault();
    }
    setAltHeld(event.altKey && event.key !== "Alt");
  }

  /**
   * Scroll selected item into view
   */
  function scrollSelectedIntoView() {
    const items = list.querySelectorAll(".at-mention-item");
    if (items[selectedIndex]) {
      items[selectedIndex].scrollIntoView({ block: "nearest" });
    }
  }

  /**
   * Pick a contact: {field, mention} says whether to insert the mention and
   * which recipient field to put the contact in ("to", "cc", "bcc", or "none"
   * for no field). Without the mention, the typed trigger and query are
   * removed, so the contact only lands among the recipients.
   */
  async function selectContact(index, { field, mention }) {
    const contact = currentContacts[index];
    if (!contact || !atTriggerRange) return;

    const displayName = contact.name || contact.email;
    const email = contact.email;

    if (mention) {
      insertMention(displayName, email);
    } else {
      removeTypedQuery();
    }

    if (field === "none") {
      return;
    }
    try {
      await browser.runtime.sendMessage({
        type: "addRecipient",
        email: email,
        name: displayName,
        field: field
      });
    } catch (e) {
      console.error(`Error adding recipient to ${field}:`, e);
    }
  }

  /**
   * Take the typed trigger and query out of the message and close the
   * dropdown, leaving the caret where they were
   */
  function removeTypedQuery() {
    const range = atTriggerRange;
    hideDropdown();
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    // Delete through the editor, so the deletion can be undone
    if (!document.execCommand("delete", false)) {
      range.deleteContents();
    }
  }

  /**
   * Replace the typed trigger and query with a mention of the contact and
   * close the dropdown
   */
  function insertMention(displayName, email) {
    const mentionSpan = document.createElement("span");
    mentionSpan.className = "at-mention";
    mentionSpan.contentEditable = "false";
    mentionSpan.dataset.email = email;
    mentionSpan.dataset.name = displayName;

    const link = document.createElement("a");
    link.className = MENTION_LINK_CLASS;
    link.href = `mailto:${email}`;
    link.textContent = `${triggerCharacter}${displayName}`;

    mentionSpan.appendChild(link);

    atTriggerRange.deleteContents();
    atTriggerRange.insertNode(mentionSpan);

    // Insert zero-width space as cursor anchor
    const cursorAnchor = document.createTextNode("\u200B");
    mentionSpan.parentNode.insertBefore(cursorAnchor, mentionSpan.nextSibling);

    hideDropdown();

    // Defer cursor positioning to next frame to let DOM settle
    requestAnimationFrame(() => {
      const selection = window.getSelection();
      const newRange = document.createRange();
      newRange.setStart(cursorAnchor, 1);
      newRange.collapse(true);
      selection.removeAllRanges();
      selection.addRange(newRange);
    });
  }

  /**
   * Handle backspace on mentions - remove last word first
   */
  function handleMentionBackspace() {
    const selection = window.getSelection();
    if (!selection.rangeCount) return false;

    const range = selection.getRangeAt(0);
    if (!range.collapsed) return false;

    let node = range.startContainer;
    let offset = range.startOffset;

    let mentionSpan = null;

    if (node.nodeType === Node.TEXT_NODE) {
      // Check if we're in or right after a zero-width space anchor
      const text = node.textContent;
      const isZwsAnchor =
        text === "\u200B" || (offset <= 1 && text.startsWith("\u200B"));

      if (offset === 0 || isZwsAnchor) {
        // Look for mention span as previous sibling
        let prev = node.previousSibling;
        if (prev && prev.classList && prev.classList.contains("at-mention")) {
          mentionSpan = prev;
        }
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      if (offset > 0) {
        const child = node.childNodes[offset - 1];
        // Check if child is a zero-width space text node
        if (
          child &&
          child.nodeType === Node.TEXT_NODE &&
          child.textContent === "\u200B"
        ) {
          const prev = child.previousSibling;
          if (prev && prev.classList && prev.classList.contains("at-mention")) {
            mentionSpan = prev;
          }
        } else if (
          child &&
          child.classList &&
          child.classList.contains("at-mention")
        ) {
          mentionSpan = child;
        }
      }
    }

    if (!mentionSpan) return false;

    const name = mentionSpan.dataset.name;
    const words = name.split(/\s+/);

    if (words.length > 1) {
      // Remove last word, keep mention
      words.pop();
      const newName = words.join(" ");

      mentionSpan.dataset.name = newName;
      const link = mentionSpan.querySelector("a");
      if (link) {
        link.textContent = `${triggerCharacter}${newName}`;
      } else {
        // Mentions inserted by version 1.0.10 are plain text
        mentionSpan.textContent = `${triggerCharacter}${newName}`;
      }
    } else {
      // Last word - delete the mention and its zero-width space anchor.
      // Without the mention, the space before it can end up at the end of the
      // line, where it collapses and the editor drops it once typing resumes,
      // so turn it into a no-break space first.
      const prevSibling = mentionSpan.previousSibling;
      if (
        prevSibling &&
        prevSibling.nodeType === Node.TEXT_NODE &&
        prevSibling.textContent.endsWith(" ")
      ) {
        prevSibling.replaceData(prevSibling.length - 1, 1, "\u00A0");
      }

      // Delete through the editor, so the deletion can be undone
      const range = document.createRange();
      range.setStartBefore(mentionSpan);

      const nextSibling = mentionSpan.nextSibling;
      if (
        nextSibling &&
        nextSibling.nodeType === Node.TEXT_NODE &&
        nextSibling.textContent.startsWith("\u200B")
      ) {
        range.setEnd(nextSibling, 1);
      } else {
        range.setEndAfter(mentionSpan);
      }

      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      if (!document.execCommand("delete", false)) {
        range.deleteContents();
      }
    }

    return true;
  }

  /**
   * Prepare mentions for sending: give links from older versions the
   * plain-text-friendly class, and remove the zero-width space cursor anchors,
   * which would otherwise stay in the sent message as invisible characters
   */
  function prepareMentionsForSending() {
    document.querySelectorAll(".at-mention").forEach((mentionSpan) => {
      const link = mentionSpan.querySelector("a");
      if (link) {
        link.className = MENTION_LINK_CLASS;
      }

      const next = mentionSpan.nextSibling;
      if (!next || next.nodeType !== Node.TEXT_NODE) return;

      const text = next.textContent.replace(/\u200B/g, "");
      if (!text) {
        next.remove();
      } else if (text !== next.textContent) {
        next.textContent = text;
      }
    });
  }

  /**
   * Handle clicks outside dropdown to close it (clicks inside its shadow root
   * are reported with the host as their target)
   */
  function handleDocumentClick(event) {
    if (!dropdownHost.contains(event.target)) {
      hideDropdown();
    }
  }

  // Initialize when DOM is ready
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
