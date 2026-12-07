# Changelog

Notable changes to Whorl, newest first.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Added

- Contacts from the [CardBook](https://addons.thunderbird.net/thunderbird/addon/cardbook/) add-on are suggested when it is installed. A new setting turns this off.
- Mentioned contacts can go to Cc or Bcc as well as To, or be only mentioned. Four actions at the bottom of the suggestion list show their shortcuts and can be clicked: Enter mentions the contact and adds it to the default field, Shift+Enter to the other of To and Cc, Ctrl+Enter only mentions it, and Ctrl+Shift+Enter adds it to Bcc (Command instead of Ctrl on macOS). The setting "Enter adds to" picks the default: To, Cc or nothing. It replaces the "Automatically add mentioned contacts to the To field" checkbox, and switching that off before carries over as "Nothing (mention only)".
- With Alt, the To, Cc and Bcc shortcuts add the contact without the mention and remove the typed `@query`, which adds a recipient without leaving the message body. Holding Alt switches the list's labels to this.
- Tab or Shift+Tab moves between the contacts and the actions; among the actions the arrow keys choose one and Enter does it, so no key combination is needed.
- While Ctrl or Shift is held, the actions it leads to are highlighted, with the held keys in bold in their shortcuts, so the outcome shows before Enter is pressed.
- Unit tests for the contact helpers and the background script, run by a GitHub Actions workflow.

### Changed

- Tab no longer picks a contact; Enter or a click does.
- A contact who is already a recipient moves to the field just chosen.
- Every address of a contact is suggested, not only the first two, and the search ignores diacritics: `@ruz` finds Růžička. Each word of the query has to match (`@jan nov`), and matches at the start of a word come first. The blocklist ignores diacritics too.
- The XPI build is reproducible: `scripts/package.sh` and `scripts/package.ps1` run one Python script, `scripts/package.py`, which gives a byte-identical XPI for the same source on every platform, so a release can be checked against its tag. Building needs Python 3.8 or later. CI builds on Linux and Windows and compares the two.

### Fixed

- A contact named "Last, First", or with dots, parentheses or quotes in the name, was added to the To field as two broken recipients. Display names are now quoted where needed.
- Addresses in vCard properties with a group prefix (`item1.EMAIL`, as Google and Apple contacts write them), names in `FN` with parameters, folded lines and escaped characters were missed or garbled. Contacts without `FN` take their name from `N` or `ORG`.
- A bare trigger character listed no address book contacts.
- The contact under the mouse pointer was highlighted as well as the one chosen with the arrow keys, so a pointer resting over the list left a second contact highlighted. Only the chosen one is highlighted now, and the list opening or changing under a pointer at rest no longer moves the choice to it.
- Each letter typed after `@` starts its own contact lookup, and with a slow address book a late answer could replace a newer one, or reopen the list after the contact had been picked or the `@query` deleted; that list then reacted to nothing until the window was closed. Only the answer to the latest lookup counts now.

## 1.0.11 (November 22, 2026)

### Fixed

- Mentions are `mailto:` links again in HTML messages. In plain-text messages they still read as just `@Name`.

## 1.0.10 (November 22, 2026)

### Fixed

- In plain-text messages, mentions were followed by `<mailto:...>` and an invisible zero-width space.
- Deleting a mention with Backspace could lose the space before it, so typing `@` straight after didn't open the dropdown.
- Deleting a mention with text right after it left an invisible character behind.

### Added

- Deleting a mention with Backspace can be undone.

### Changed

- The autocomplete dropdown renders in a shadow root and is closed before a message is sent.
- Mentions are plain `@Name` text instead of `mailto:` links. (Reverted in 1.0.11.)

## 1.0.9 (November 22, 2026)

### Fixed

- The autocomplete dropdown stayed in the message body after it closed. It's now removed when it closes, and copies left by older versions are removed from drafts, replies and forwards.

## 1.0.8 (January 30, 2026)

### Fixed

- The background script could set itself up twice when a message woke it. It now records in session storage that setup has run.
- Added an empty `onStartup` listener so the background script runs when Thunderbird starts.

### Changed

- Script registration no longer retries or unregisters first.
- Removed the `onInstalled` listener. Setup runs at the top level of the background script.

## 1.0.7 (January 29, 2026)

### Fixed

- The compose script didn't load when Thunderbird started. Added `onInstalled` and `onStartup` handlers, with retries.
- Custom contacts and blocklist entries weren't saved. They're now saved as soon as they're added or removed.

### Added

- 16 and 32 px icons for tabs and toolbars.
- Favicon links on the options page.

### Changed

- Script registration retries up to 3 times, 500 ms apart.
- Existing scripts are unregistered before they're registered again.
