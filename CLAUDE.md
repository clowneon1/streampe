# StreamPe – instructions for Claude

## Rules

1. **Plan first.** Before changing anything, present a short plan and wait for explicit approval. No edits, commits, pushes or PRs before approval.
2. **Always write tests.** Every change ships with automated tests in the same PR, registered in `pc-server/tests/run-all-tests.js`. Run `npm test` in `pc-server` and report the real result before calling work done.
3. **Never commit without approval.** Leave finished changes staged (`git add`) for review. Commit, push or open a PR only after explicit approval for that specific change.
4. **Attribution.** A `Co-Authored-By: Claude` trailer on commits is fine. Never add the line "🤖 Generated with Claude Code" (with or without a link) to any commit message, PR title or PR description.

## Unslop UI work

- UI rework done with the unslop skill, on the single UI branch `audit/unslop-ui` (one PR into `release-2.5`), does not wait for approval under rules 1 and 3. Plan, edit, test and commit each component autonomously, one commit per component.
- Every UI component and screen is a commit on the one branch `audit/unslop-ui`. Do not create a new branch per component or per screen. All UI work ships in one PR.
- Push, opening or merging the PR, and any change outside `audit/unslop-ui` or outside the UI (backend, data, release config) still need explicit approval.
- Every component still ships with tests under rule 2. `npm test` must pass before each commit.
- After each component, report what changed and what was not verified.

## Working style

- Keep code, docs and replies concise and clean. No unrelated changes.
- Follow the SDLC: plan → approval → branch → implement → test → PR → review → merge. Never work directly on `main` or a `release-*` branch.
- Verify before claiming. Read the code you change, run it, and say plainly what was not verified.
