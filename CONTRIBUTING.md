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

1. CI runs the commit set on Linux alone, on a pull request and on a push to `main`. Windows and macOS run before a release, and when I start them by hand (`gh workflow run ci.yml --ref <branch> -f systems=all`, or `windows` or `macos`; Linux runs with each). A pull request runs Linux on Node 24, and a new push to it cancels the run of the push before. A push to `main` and a release also run Linux on Node 24.0.0 and on the newest Node. A release runs the commit set on all three systems on the commit of its tag, and publishes nothing unless every one is green.
2. The suite guard of `main` judges the change. A row of the four kinds the owner approves (`promise-changed`, `guard-changed`, `ci-changed`, `threshold-lowered`) lands on `main` first, in a change of its own, and names the change it approves. Every other weakening it finds needs its row in `tests/weakenings.md`, in the same change.
3. The change lands on `main` only after both are green.

## Before a release

The Nightly does not run by itself. Before a release it runs by hand, whole, on the tagged commit (`gh workflow run nightly.yml --ref <branch at that commit>`), and that run must be green. The release workflow does not check this today: 0.1.0 is released without a Nightly on the owner's word, and the job that checks it returns after that release ([decision 236](design/decisions.md#236-010-is-released-without-a-nightly-and-the-gate-returns-after-it)). To prove one fix on a branch, run only the jobs and tests that show it ([tests/README.md](tests/README.md#the-nightly-by-hand)); such a run does not count for a release. CI runs `npm run real` and `claude plugin validate` on every push to `main` and every pull request. These steps run by hand before the tag ([decision 58](design/decisions.md#58-acceptance-tests-that-run-outside-npm-test)):

- a person reads the README and the plugin's files for their wording and for names of other tools;
- when `node film/check.mjs` failed on a change since the last release, the loop is rendered again with `node film/render.mjs` ([film/README.md](film/README.md)).

The release goes out in this order, because the marketplace names the plugin by the tag of its release, and no agent can install the plugin while `main` names a tag that GitHub does not have ([decision 242](design/decisions.md#242-the-marketplace-names-the-plugin-of-the-last-release-by-its-tag)):

1. The version commit, on a branch of its own, sets the new version in `package.json`, `package-lock.json` and the three manifests of the plugin, and the new tag in the `ref` of `.claude-plugin/marketplace.json`. It also moves the two descriptions there to the block `marketplace-manifest-next` of `tests/expected/examples.md`, since until then they describe the plugin of the release before. The commit set is red when the version and the `ref` differ, and when the text stays behind.
2. I push the tag of that commit, `git push origin vX.Y.Z`, before the branch is merged. Until then the job `plugin` of CI is red on the pull request.
3. When the release workflow has published to npm, I run the job `plugin` of the pull request again and merge it. From then on the agents install the plugin of the new release.

When the release workflow stops before it publishes, `main` still names the release before, so nothing changes for the agents. The pull request still waits, although the job `plugin` can now pass, because that job looks only for the tag. I delete the tag, mend the branch and push the tag again on its new commit.

The tests with a live model, `npm run stability` and `node tests/live/run.ts`, run too when the prompt, the providers or the plugin changed since their last result ([decision 75](design/decisions.md#75-when-the-tests-with-a-live-model-run)).

## After the tag

The release workflow installs the new version from npm on Linux, macOS and Windows and takes the first steps of the quick start with it. That job runs after the publish, so a red one stops nothing: the release then needs a fix in a new version.

Once the release workflow has made the GitHub release, I attach the hero to it: `hero.gif` and the `chapters.json` that `node film/render.mjs --out <folder> --only hero` writes. Then I run `node film/publish.mjs --release <tag>`, which lists it in `film/published.json` and puts the hero of that release at the top of the README, and I deploy the landing page and the docs again ([film/README.md](film/README.md#where-the-chapters-live)).
