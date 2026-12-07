<div align="center">
	<br>
	<br>
	<img src="src/icon-96.png" alt="Whorl" height="96">
	<br>
	<br>
	<h1>Whorl</h1>
	<b>@-mention your contacts in Thunderbird.</b>
	<br>
	<br>
</div>

## Features

- Type `@` in the message body to get a list of matching contacts.
- Contacts come from your address books, the message's current recipients, the [CardBook](https://addons.thunderbird.net/thunderbird/addon/cardbook/) add-on when it is installed, and a list of custom contacts you keep in the settings.
- Every address of a contact is offered, not only the first two, and the search ignores case and diacritics: `@ruz` finds Růžička. Several words narrow the search down (`@jan nov`).
- A blocklist keeps contacts out of the suggestions.
- The trigger character can be changed from `@` to something else.
- Every action has a shortcut, shown at the bottom of the suggestion list: Enter mentions the contact and adds it to the default field (To, unless the settings say otherwise), Shift+Enter to the other of To and Cc, Ctrl+Enter only mentions it, and Ctrl+Shift+Enter adds it to Bcc. On macOS, Command takes the place of Ctrl. While Ctrl or Shift is held, the actions they lead to are highlighted, the held keys in bold.
- Add Alt to the To, Cc or Bcc shortcut to add the contact to that field without the mention: the typed `@query` goes away, so you can add a recipient without leaving the message body. Holding Alt shows this in the list.
- A contact who is already a recipient moves to the field you chose.
- The dropdown and the settings page follow Thunderbird's light or dark theme.
- Arrow keys move through the list, Enter picks a contact (with the modifiers above), and Escape closes the list. Tab moves to the actions at the bottom of the list: the arrow keys choose one, Enter does it (Alt+Enter without the mention), and Tab (or Shift+Tab) goes back to the contacts. Clicking a contact or an action works too, with the same modifiers.

## Requirements

- Thunderbird 128 or later
- HTML compose mode (mentions don't work when composing in plain text)

## Installation

### From a release

1. Download the latest `.xpi` file from [Releases](https://github.com/dend/whorl/releases).
2. In Thunderbird, open Add-ons and Themes from the Tools menu.
3. Click the gear icon and choose Install Add-on From File.
4. Select the `.xpi` file.

### From source

1. Clone this repository.
2. In Thunderbird, open Add-ons and Themes from the Tools menu.
3. Click the gear icon and choose Debug Add-ons.
4. Click Load Temporary Add-on and select `src/manifest.json`.

## Usage

1. Start a new message or a reply.
2. In the body, type `@` and the start of a name or email address.
3. Pick a contact with the arrow keys and Enter, or click it.
4. The bottom of the list shows what each shortcut does: Enter, Shift+Enter, Ctrl+Enter (mention only) and Ctrl+Shift+Enter (Bcc). Hold Alt to add the contact to To, Cc or Bcc without a mention. Rather not hold several keys at once? Press Tab, choose an action with the arrow keys and press Enter; Tab again goes back to the contacts.

The mention links to the person's email address, and they're added to the chosen field, or moved there if they are in another one. If the message goes out as plain text, the mention is just `@Name`.

Backspace right after a mention removes the last word of the name first ("@John Smith" becomes "@John"), then the whole mention.

## Settings

To open the settings, find Whorl in Add-ons and Themes and click Options, or right-click it and choose Options.

- Trigger character (default `@`)
- Maximum number of contacts in the list (default 10)
- What Enter does: add mentioned contacts to To or Cc, or only mention them
- Which sources to search: address books, current recipients, CardBook, custom contacts
- Custom contacts (name and email)
- Blocklist entries, matched against names and email addresses

## Files

- `src/` is the extension itself. `contacts.js` parses vCards and recipients and matches contacts against the query, `background.js` searches contacts and handles recipients, `compose-script.js` runs the dropdown and inserts mentions, `compose-styles.css` styles mentions, and `options.html`, `options.js` and `options.css` are the settings page.
- `scripts/` has `package.py` to build the XPI, run by `package.sh` and `package.ps1`, `release.sh` and `release.ps1` to tag a release, and `resize-icons.ps1` to make the 16 and 32 px icons from the 96 px one.
- `tests/` has the unit tests.
- `dist/` is where built XPI files go.

## Permissions

- `compose`: read and change the recipients of the message you're writing, and prepare it for sending
- `addressBooks`: search your address books
- `scripting`: add the autocomplete to compose windows
- `storage`: save your settings

## CardBook

CardBook keeps its contacts in its own storage, which Thunderbird's address book
API does not see. Whorl asks CardBook directly instead, through the
search CardBook offers other add-ons (`simpleMailRedirection.contacts`). This
needs no extra permission and does nothing when CardBook is not installed.
CardBook is only asked once something has been typed after the trigger
character, so a bare `@` lists recipients, address book and custom contacts.

## Building

```bash
# Linux/macOS
./scripts/package.sh

# Windows
.\scripts\package.ps1
```

The XPI goes in `dist/`. Building needs Python 3.8 or later, standard library only.

The build is reproducible: the same source gives a byte-identical XPI on Linux,
macOS and Windows. `scripts/package.py` stores the files of `src/` uncompressed,
in a fixed order, with fixed permissions and with the date of the version from
`CHANGELOG.md` (1980-01-01 for a version without a dated heading), and
`.gitattributes` keeps LF line endings in every checkout. CI builds on Linux and
on Windows and fails if the two XPIs differ.

To check that a released XPI was built from the tagged source (releases made
after this change), build the tag and compare the hashes:

```bash
git checkout X.Y.Z
./scripts/package.sh                   # prints the SHA-256 of the XPI it built
sha256sum ~/Downloads/whorl-X.Y.Z.xpi  # the release asset
```

## Testing

The unit tests cover the helpers in `src/contacts.js` and, against a minimal
fake of the Thunderbird API (`tests/fake-browser.js`), the contact search and
recipient handling in `src/background.js`. They run on Node.js 26 with no other
dependencies:

```bash
node --test "tests/*.test.js"
```

## Releasing

GitHub Actions builds and publishes a release when a version tag is pushed. The release script does the tagging:

```bash
# Linux/macOS
./scripts/release.sh 1.0.0

# Windows
.\scripts\release.ps1 1.0.0
```

It checks the version format, sets the version in `src/manifest.json`, commits that change, and creates and pushes the tag.

## License

MIT

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

---

Created by [Den](https://den.dev)
