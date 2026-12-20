#!/bin/bash
# Builds dist/<identifier>.blueprint for every extension: the folder as committed, plus the LICENSE.
# Usage: tools/package.sh [ref]   (default HEAD; uncommitted changes are never packaged)
set -euo pipefail
# shellcheck source=tools/extensions.sh
. "$(dirname "$0")/extensions.sh"
REF="${1:-HEAD}"
cd "$ROOT"
mkdir -p dist

for dir in "${EXTENSIONS[@]}"; do
    id=$(identifier_of "$dir")
    T=$(mktemp -d)
    git archive "$REF" "$dir" | tar -x -C "$T"
    git show "$REF:LICENSE" >"$T/$dir/LICENSE"
    rm -f "dist/$id.blueprint"
    (cd "$T/$dir" && zip -q -r -X "$ROOT/dist/$id.blueprint" .)
    rm -rf "$T"
    echo "dist/$id.blueprint ($(git rev-parse --short "$REF"))"
done
