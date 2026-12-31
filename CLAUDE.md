# aibhlinn.ai: notes for Claude

`README.md` is the guide to this repo: what each file is, what the deploy guard checks, and how the site is published.

This file, `docs/`, `GLOSSARY.md` and `.gitignore` are for people and agents working in the repo. The deploy leaves them out of the published site (the copy step in `.github/workflows/deploy.yml`). A new file at the repo root that is not a page of the site needs adding to that step in the same change.

## Agent skills

### Issue tracker

Issues and specs live as local markdown files under `.scratch/`, which is gitignored: this repo is public, so nothing is published to GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, each label equal to its name: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root, made only when a term or decision is settled. Both are public on GitHub, so product terms only. See `docs/agents/domain.md`.
