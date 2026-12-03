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

# Install the pinned dependency set for development
[group("dev")]
setup:
    pnpm install --frozen-lockfile

# Sync GitHub submission issues into the Baserow inbox
[group("ship")]
issues:
    node scripts/sync-github-issues.mjs
