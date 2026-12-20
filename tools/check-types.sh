#!/bin/bash
# Type-checks the components of every extension inside a Pterodactyl with Blueprint,
# as they end up after installing. Only errors in our files count.
#   PANEL=<root of Pterodactyl + Blueprint, with node_modules>  tools/check-types.sh
# It modifies the panel it is given: use a disposable clone, never a panel in use.
set -euo pipefail
# shellcheck source=tools/extensions.sh
. "$(dirname "$0")/extensions.sh"
P="${PANEL:?set PANEL to the root of a test panel}"
[ -d "$P/node_modules" ] || { echo "missing $P/node_modules (run yarn install in the panel)" >&2; exit 2; }

ours='^$'
for dir in "${EXTENSIONS[@]}"; do
    id=$(identifier_of "$dir")
    D="$P/resources/scripts/blueprint/extensions/$id"
    rm -rf "$D"
    mkdir -p "$D"
    cp "$ROOT/$dir"/components/*.ts* "$D/"
    if [ -f "$ROOT/$dir/private/install.sh" ]; then
        mkdir -p "$P/.blueprint/extensions/$id/private"
        cp "$ROOT/$dir/private/"*.sh "$P/.blueprint/extensions/$id/private/"
        PTERODACTYL_DIRECTORY="$P" EXTENSION_IDENTIFIER="$id" bash "$ROOT/$dir/private/install.sh"
    fi
    ours+="|^resources/scripts/blueprint/extensions/$id/"
done

OUTPUT="$(mktemp)"
trap 'rm -f "$OUTPUT"' EXIT
(cd "$P" && node_modules/.bin/tsc --noEmit -p .) >"$OUTPUT" 2>&1 || true
TOTAL=$(grep -cE '^[^ ].*\([0-9]+,[0-9]+\): error' "$OUTPUT" || true)
if grep -E '\([0-9]+,[0-9]+\): error' "$OUTPUT" | grep -E "$ours"; then
    echo "FAIL: TypeScript errors in the extensions (above)"
    exit 1
fi
echo "Extensions compile: 0 errors of their own ($TOTAL in the rest of the panel, not ours)"
