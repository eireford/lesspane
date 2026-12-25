#!/usr/bin/env bash
# Stop hook for Claude Code (.claude/settings.json): an agent can't end its turn on code that fails the checks.
#
# Runs only when this checkout differs from origin/main in something other than docs, and only once per state of
# the files: a pass is remembered (in the git dir, never committed) until a file changes again. On failure it prints
# the end of the output and exits 2, which sends the agent back to fix it. The build and the browser smoke test are
# left to `npm run verify`, the pull request check and the pipeline.
set -uo pipefail
cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/../..}" || exit 0
git rev-parse --git-dir >/dev/null 2>&1 || exit 0

code() { grep -vE '(^|/)docs/|\.md$|^\.github/|^\.claude/' || true; }
base=$(git merge-base HEAD origin/main 2>/dev/null || echo HEAD)
changed=$({ git diff --name-only "$base"; git ls-files --others --exclude-standard; } | sort -u | code)
[ -z "$changed" ] && exit 0

state=$({ git rev-parse HEAD; git diff HEAD; git ls-files --others --exclude-standard | code | xargs -r sha256sum 2>/dev/null; } | sha256sum | cut -d' ' -f1)
stamp="$(git rev-parse --git-dir)/claude-verify-passed"
[ "$(cat "$stamp" 2>/dev/null)" = "$state" ] && exit 0

if [ ! -d node_modules ]; then
  echo "verify hook: no node_modules here, so the checks did not run. Run npm ci, then npm run verify." >&2
  exit 0
fi

log=$(mktemp)
if { npm run --silent lint && npm run --silent check && npm test --silent; } >"$log" 2>&1; then
  echo "$state" >"$stamp"
  rm -f "$log"
  exit 0
fi
{
  echo "The checks fail (npm run lint, npm run check, npm test). Fix the cause; don't loosen a test to pass."
  tail -n 60 "$log"
} >&2
rm -f "$log"
exit 2
