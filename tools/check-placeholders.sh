#!/bin/bash
# Blueprint replaces {name}, {version}, {mode}, {target}… in the files of an extension at install time, so a JSX
# expression such as {name} would turn into "Kyu Command History" and break the build. Only {identifier} is meant to be
# replaced in code; the admin views use {author} and {version} on purpose and are not checked.
set -uo pipefail
# shellcheck source=tools/extensions.sh
. "$(dirname "$0")/extensions.sh"
cd "$ROOT" || exit 1

pattern='(^|[^!])\{(name!?|author|version|random|timestamp|mode|target|root(/[a-z]+)?|webroot(/[a-z]+)?|engine|is_target)\}'
found=""
for dir in "${EXTENSIONS[@]}"; do
    found+=$(find "$dir"/{components,public} -type f -print0 2>/dev/null | xargs -0 -r grep -nE "$pattern" || true)
done
if [ -n "$found" ]; then
    echo "$found"
    echo "Blueprint would replace these placeholders at install time; rename the variable or escape it as !{...}." >&2
    exit 1
fi
echo "No Blueprint placeholders in the extension code"
