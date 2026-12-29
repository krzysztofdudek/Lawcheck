# Contributing

## Issues

Issues are welcome: a bug, a confusing message, a page of `docs/` that is wrong or missing. For a bug, the issue form asks for the output of `lawcheck doctor`, the command you ran and what it printed.

A security problem goes to [SECURITY.md](SECURITY.md), not to a public issue.

## Pull requests

Open an issue first, and say what you would change. Open the pull request once I answer in the issue that the change fits. A change that weakens a test needs an approved row in `tests/weakenings.md`, and the suite guard refuses it without one. The answer in the issue comes first, so you do not write a change that the guard then refuses.

## Building and testing

All code runs in the dev container in `.devcontainer/`, except the steps below that need Claude Code on the host. On a fresh clone:

    npm ci
    npm run build
    npm test

`npm run build` compiles `src/` to `dist/` and copies the grammars from the installed Runes package. `npm test` builds again and runs the commit set, with no network and no key.

Before you open a pull request, run the tests your change touches:

    node tests/run.ts loop <test files>

The whole commit set runs in CI on Linux on the pull request, so you do not run it here first. To repeat a red of CI on your machine, run the gate:

    npm run gate -- --base origin/main

It runs `npm test`, the suite guard of the base, and prints the pack a reviewer reads: the tests added, changed and removed, and which of them fail on the base.

[tests/README.md](tests/README.md) describes the layers of tests, the labels in test names and the rules of the suite guard. [design/architecture.md](design/architecture.md) follows one run through the code. [design/decisions.md](design/decisions.md) lists the choices that look like mistakes and are not.

## Lawcheck checks itself

`.lawcheck/` holds the law of this repository, and `npm test` checks the code against it. After you edit a file under `src/`, run `npm run build` before `node dist/cli.js check`, because the check runs the build, not the source.

## What a change goes through

1. CI runs the commit set on Linux alone, on a pull request and on a push to `main`. Windows and macOS run in the release gate, and when I start them by hand (`gh workflow run release-gate.yml --ref <branch> -f jobs=commit`, with `-f os=windows-latest` or `-f os=macos-latest` for one of them). A pull request runs Linux on Node 24, and a new push to it cancels the run of the push before. A push to `main` or to a branch `release/**` also runs Linux on Node 24.0.0 and on the newest Node.
2. The suite guard of `main` judges the change. A row of the four kinds the owner approves (`promise-changed`, `guard-changed`, `ci-changed`, `threshold-lowered`) lands on `main` first, in a change of its own, and names the change it approves. Every other weakening it finds needs its row in `tests/weakenings.md`, in the same change.
3. The change lands on `main` only after both are green.

## Before a release

A release needs one green run of the release gate, `.github/workflows/release-gate.yml`, on the exact commit that goes out. The run holds everything that is heavy: Windows and macOS, the last release beside the candidate on large repositories, planted faults, new random cases, other versions of git, the limits, and the package installed on three systems. It asks no model anything. [tests/README.md](tests/README.md#the-release-gate) lists its parts.

One command starts it, and the job `release gate` gives its answer at the commit:

    gh workflow run release-gate.yml --ref <branch>

On a commit whose version is on npm already, the same command is a rehearsal. It runs every part, lists what a release still needs, and counts for no release. I run it on `main` once the last change of a version is in.

The release goes out in this order. The marketplace names the plugin by the tag of its release, and no agent can install the plugin while `main` names a tag that GitHub does not have ([decision 242](design/decisions.md#242-the-marketplace-names-the-plugin-of-the-last-release-by-its-tag)).

1. The rehearsal on `main` is green.
2. The version commit goes on a branch `release/X.Y.Z`. It changes these places:
   - the version in `package.json`, `package-lock.json` (twice) and the three manifests of the plugin, and the tag in the `ref` of `.claude-plugin/marketplace.json`;
   - the section of the CHANGELOG with its date, and nothing left under Unreleased, with the same text in `docs/changelog.md`. When a line that `tests/real/beside/allowed-differences.json` quotes changes, it changes there too;
   - the text of the marketplace. The block `marketplace-manifest-next` of `tests/expected/examples.md` is copied over the block `marketplace-manifest` there, and its two descriptions into `.claude-plugin/marketplace.json`, since until then both describe the plugin of the release before;
   - the version that the pages name: the first line of `docs/support.md`, which the landing page takes, "This page describes" in `docs/install.md`, and in `docs/commands.md` the output of `--version` and the law that `init` writes ([decision 161](design/decisions.md#161-a-release-moves-the-version-its-pages-show));
   - `docs/upgrade.md`, which leads from the release before to this one;
   - `film/hero/README.md`, once the new build has printed the lines of the hero again;
   - the version in the block `plugin-manifest` of `tests/expected/examples.md` and in the tests that hold the output of `--version`;
   - the results of the four points below in `tests/release/results.json`.

   A law of an example keeps its line `lawcheck: 0.1.0`, because a law needs no edit for a new release. To find a place this list misses, search for the number of the release before, outside the CHANGELOG, `design/` and `film/`.

   The commit set is red when the version and the `ref` differ, and when the text of the marketplace stays behind, and the gate is red with it. The push of the branch starts CI, whole on Linux. That run does not ask for the tag, so its check `commit set` can be green while the one of the pull request, which asks, is red. The gate reads the run of the push. Before the merge I look at the run of the pull request.
3. I start the release gate on that branch. It waits for the run of CI and is green only when that run is.
4. I push the tag of the commit, `git push origin vX.Y.Z`. The release workflow finds the green gate of that commit, compares the sha256 of its package and publishes that file. It builds nothing and tests nothing again.
5. When npm has the version, I merge the pull request of the branch. Its job `plugin` was red until the tag was there, so I run it again first. The job looks only for the tag, not for the version on npm, so it can pass before the publish. From the merge on, the agents install the plugin of the new release.

Until step 5, `main` names the release before, so a red at any earlier step changes nothing for the agents:

- **The gate is red.** I wait for the end of the run, so that I see every fault at once. A part that lost its machine or its network runs again alone, with "Re-run failed jobs". Any other red is mended, and the gate runs whole on the new commit.
- **The release workflow refuses the tag.** Nothing is published. The newest whole gate on the commit decides, so a red, cancelled or unfinished one is refused although an older one is green, and the message names it. When only the gate was missing, I start it and run the release workflow again. When the commit has to change, I delete the tag and push it again on the new commit, after its own green gate.
- **The publish fails.** I run the job `publish` again. The gate still stands, and its package is kept for 30 days.

Four points need a person or a model, so they are no part of the gate. The gate reads their results from `tests/release/results.json`, where each has the version it was run for, the word `green` and a hash of what was checked. A release without them is red: `projects` (projects that already have a law get the same result from both versions), `reviewers` (each real reviewer rejects a bad file and passes a good one), `setup` (the setup skill writes laws that work) and `texts` (the README, the site, the plugin and the changed pages of `docs/` are true for this version).

The job `papers` counts each hash again, so a result whose subject changed since is red, and only that point has to be repeated ([decision 257](design/decisions.md#257-the-four-points-are-written-by-one-command-with-a-hash-of-what-each-checked)). One command writes the file. I run it in a clean checkout after `npm ci`, `npm run grammars` and `npm run build`, since a file an older build left in `dist/` counts too:

    node tests/release/points.ts
    node tests/release/points.ts run --repo <path> --repo <path>
    node tests/release/points.ts setup green
    node tests/release/points.ts texts green --page README.md --page docs/providers.md

Without a word it says what to repeat and why. `run` compares the last release with this build on each repository, asks each reviewer that is set up and was not asked since its question changed, and carries a result that still holds to the version of `package.json`, so it is run again after the version commit. A difference in a repository is allowed only when `--allowed <file>` names it, in the form of `tests/real/beside/allowed-differences.json`, with the folder's name as `repository`. `claude` and `codex` are taken from `PATH`. For the four services set `LAWCHECK_RELEASE_<NAME>_ENDPOINT`, `_MODEL` and, but for `ollama`, `_KEY`, where `<NAME>` is `OLLAMA`, `ANTHROPIC`, `OPENAI` or `OPENAI_COMPATIBLE`.

GitHub sometimes has no Mac for a run. Then I cancel the run once its other parts have ended, and run every macOS part on my own Mac, in a clean checkout of the same commit after `npm ci`:

    node tests/release/macos-set.ts <number of the run>

When all of them are green, the command leaves the mark `macOS set` at the commit, and I run the job `release gate` again. It takes the mark in place of the parts that got no machine. A macOS part that got a machine in its last attempt and was red stays red.

When `node film/check.mjs` failed on a change since the last release, the loop is rendered again with `node film/render.mjs` ([film/README.md](film/README.md)).

The 120 questions of `node tests/live/run.ts` run only when the text of the question or the arguments of the reviewers' programs changed, which the hash of the point `reviewers` tells. While the hashes stand, a release asks none. `npm run stability` measures the model, not the release, and is no part of one ([decision 75](design/decisions.md#75-when-the-tests-with-a-live-model-run)).

## After the tag

The release workflow installs the new version from npm on Linux, macOS and Windows and takes the first steps of the quick start with it, as the gate did with the file before the tag. That job runs after the publish, so a red one stops nothing: the release then needs a fix in a new version.

Once the release workflow has made the GitHub release, I attach the hero to it: `hero.gif` and the `chapters.json` that `node film/render.mjs --out <folder> --only hero` writes. Then I run `node film/publish.mjs --release <tag>`, which lists it in `film/published.json` and puts the hero of that release at the top of the README, and I deploy the landing page and the docs again ([film/README.md](film/README.md#where-the-chapters-live)). Readers get the landing page at `chrisdudek.com/toolbox/lawcheck`, from what this deploy puts on the host of the landing page ([site/landing/README.md](site/landing/README.md#where-the-page-is-served)).
