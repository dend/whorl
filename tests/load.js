"use strict";
// Loads an extension script the way the background page does: as a classic
// script, then hands back the global it defines. The script runs in this
// realm (runInThisContext), so the objects it returns compare equal to test
// literals under assert.deepStrictEqual.

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadScript(file, globalName) {
  const filename = path.join(__dirname, "..", "src", file);
  const code = fs.readFileSync(filename, "utf8");
  return vm.runInThisContext(`${code}\n;${globalName}`, { filename });
}

module.exports = { loadScript };
