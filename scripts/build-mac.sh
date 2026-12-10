#!/bin/bash
# Builds KeepMind.app for this Mac's processor and signs it ad hoc (required to run on Apple Silicon).
# Prints the path of the built app as the last line.
set -euo pipefail
cd "$(dirname "$0")/.."
npx vite build --logLevel error
npx electron-builder --mac --dir --publish never >/dev/null
APP=$(ls -d release/mac*/KeepMind.app | head -1)
codesign --force --deep -s - "$APP" 2>/dev/null
echo "$PWD/$APP"
