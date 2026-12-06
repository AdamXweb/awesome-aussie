# List available commands
default:
    @just --list

# Build the lists and SQLite from the public Git snapshot
[group("ship")]
build:
    node scripts/build-directory.mjs

# Refresh the snapshot using a Baserow read-only token, then rebuild
[group("ship")]
export:
    node scripts/export-directory.mjs
    node scripts/build-directory.mjs

# Install the build dependencies and the browser used to draw social images
[group("dev")]
setup:
    pnpm install --frozen-lockfile
    pnpm exec playwright-core install chromium --only-shell

# Sync GitHub submission issues into the Baserow inbox
[group("ship")]
issues:
    node scripts/sync-github-issues.mjs

# Confirm the Baserow fields the export and inbox sync read (read-only)
[group("check")]
check-schema:
    node scripts/check-schema.mjs

# Check the links in the published lists against the committed snapshot
[group("check")]
check-links:
    node scripts/check-links.mjs
