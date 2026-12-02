# Paceday web — Claude Code guidance

@AGENTS.md

## Working in CodeDen

CodeDen builds Paceday work from GitHub issues (full process: the api repo's `docs/factory/README.md` §9, read with `gh api repos/Enach/clockwise-like/contents/docs/factory/README.md -H "Accept: application/vnd.github.raw"`; merges go through `scripts/factory/merge-when-green.sh`).

- **One issue = one PR in this repo.** The PR title starts with `[PAC-N]`, the issue's number; keep CodeDen's `codeden/...` branch (its name carries `pac-N` from the issue title).
- **The api repo (`Enach/clockwise-like`) is read only through `gh`**: `gh api repos/Enach/clockwise-like/contents/<path>?ref=<branch>` (add `-H "Accept: application/vnd.github.raw"` for the file itself), `gh pr list -R Enach/clockwise-like --search "[PAC-N] in:title"`, `gh pr view <n> -R Enach/clockwise-like`, `gh pr diff <n> -R Enach/clockwise-like`. Never through `../clockwise-like`, `~/paceday/...` or any other path outside this worktree.
- Never read or list `~/.codeden`.
- Scratch files go in `.scratch/` inside the worktree (git-ignored), not `/tmp`.
- **Paired contract change** (the api issue changes the contract, this issue regenerates `src/api/generated/`): CI checks each half against the other repo's open PR titled `[PAC-N]` (`scripts/ci/pair-branch.sh`; api repo `docs/factory/README.md` §3 "Paired branches"), and both CIs are green only while **both PRs are open at once**. Do not wait for the api PR to merge: start once it is open.
  1. Find the api PR and its branch: `gh pr list -R Enach/clockwise-like --state open --search "[PAC-N] in:title" --json number,title,headRefName`. Exactly one should be open; if there are several, stop and ask (the pairing will not choose either).
  2. Regenerate from that branch's bundle:
     ```bash
     mkdir -p .scratch
     gh api "repos/Enach/clockwise-like/contents/contracts/openapi/openapi.yaml?ref=<api branch>" \
       -H "Accept: application/vnd.github.raw" > .scratch/openapi.yaml
     make openapi CONTRACT="$PWD/.scratch/openapi.yaml"
     make openapi-check CONTRACT="$PWD/.scratch/openapi.yaml"
     ```
     Commit `src/api/generated/` as generated; never edit it by hand.
  3. Open this PR, titled `[PAC-N] …`. Its CI pairs with the api PR and goes green; the api PR's CI is re-run in full (`gh run rerun <run-id> -R Enach/clockwise-like`, not `--failed`) so it pairs with this one.
  4. The api PR merges first, then this one.
  Keep at most one open `[PAC-N]` PR per repo while the pair is in flight: with two, the pairing will not guess and uses `main` (red).
