# Paceday web — Claude Code guidance

@AGENTS.md

## Working in CodeDen

CodeDen builds Paceday work from GitHub issues (full process: the api repo's `docs/factory/README.md` §9, read with `gh api repos/Enach/clockwise-like/contents/docs/factory/README.md -H "Accept: application/vnd.github.raw"`; merges go through `scripts/factory/merge-when-green.sh`).

- **One issue = one PR in this repo.** The PR title starts with `[PAC-N]`, the `PAC-N` from the issue title (not the GitHub issue number; the api and web issues of a pair carry the same `PAC-N`); keep CodeDen's `codeden/...` branch, which normally carries `pac-N` from the issue title; check with `git branch --show-current`, because CI finds a paired PR only from the `pac-N` in this branch's name.
- **The api repo (`Enach/clockwise-like`) is read only through `gh`**: `gh api repos/Enach/clockwise-like/contents/<path>?ref=<branch>` (add `-H "Accept: application/vnd.github.raw"` for the file itself), `gh pr list -R Enach/clockwise-like --state open --json number,title,headRefName --jq '.[] | select(.title | ascii_downcase | startswith("[pac-N]"))'` (the same match CI uses; `--search "[PAC-N]"` also returns titles that only mention it), `gh pr view <n> -R Enach/clockwise-like`, `gh pr diff <n> -R Enach/clockwise-like`. Never through `../clockwise-like`, `~/paceday/...` or any other path outside this worktree.
- Never read or list `~/.codeden`.
- Scratch files go in `.scratch/` inside the worktree (git-ignored), not `/tmp`.
- **Paired contract change** (the api issue changes the contract, this issue regenerates `src/api/generated/`): CI checks each half against the other repo's open PR titled `[PAC-N]` (`scripts/ci/pair-branch.sh`; api repo `docs/factory/README.md` §3 "Paired branches"), and both CIs are green only while **both PRs are open at once**. Do not wait for the api PR to merge: start once it is open.
  1. Find the api PR and its branch, with the match CI uses (title starts with `[PAC-N]`, lower-cased here):
     ```bash
     gh pr list -R Enach/clockwise-like --state open --json number,title,headRefName        --jq '.[] | select(.title | ascii_downcase | startswith("[pac-N]"))'
     ```
     Exactly one should be listed; if there are several, stop and ask (the pairing will not choose either). Also check that this worktree's branch (`git branch --show-current`) contains `pac-N`: without it CI pairs with api `main`.
  2. Regenerate from that branch's bundle:
     ```bash
     mkdir -p .scratch
     gh api "repos/Enach/clockwise-like/contents/contracts/openapi/openapi.yaml?ref=<api branch>" \
       -H "Accept: application/vnd.github.raw" > .scratch/openapi.yaml
     make openapi CONTRACT="$PWD/.scratch/openapi.yaml"
     make openapi-check CONTRACT="$PWD/.scratch/openapi.yaml"
     ```
     Commit `src/api/generated/` as generated; never edit it by hand.
  3. Open this PR, titled `[PAC-N] …`. Its CI pairs with the api PR and goes green. Then re-run the api PR's CI in full, so it pairs with this PR (you own this step; the api session has usually ended):
     ```bash
     run=$(gh run list -R Enach/clockwise-like --branch "<api branch>" --workflow ci --limit 1 --json databaseId --jq '.[0].databaseId')
     gh run rerun "$run" -R Enach/clockwise-like   # not --failed: the "pair web branch" job must run again
     ```
     If the token cannot re-run api workflows, say so in the PR body and in the session; do not skip it silently.
  4. The api PR merges first, then this one.
  Keep **one `[PAC-N]` pair in flight at a time across both repos**: do not open another `[PAC-N]` PR in either repo until both halves of this one have merged. With two candidates the pairing will not guess and uses `main` (red); with one unrelated candidate it pairs with the wrong PR.
