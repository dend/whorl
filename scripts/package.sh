#!/bin/sh
#
# Package Whorl extension as XPI
# Usage: ./scripts/package.sh
#
# The packaging itself is scripts/package.py, which scripts/package.ps1 runs
# too, so the XPI is byte-identical on every platform.
#

set -eu

if ! command -v python3 >/dev/null 2>&1; then
    echo "package.sh: python3 not found" >&2
    exit 1
fi

exec python3 "$(dirname "$0")/package.py"
