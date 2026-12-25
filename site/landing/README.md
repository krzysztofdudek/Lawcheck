# The landing page

This folder is the page at lawcheck.dev. It is plain HTML, CSS and JavaScript, with no framework. It asks no other host for anything.

A scripted agent changes seven things on the page while you read it. A phone has room for one part less, so it is six there. The status line keeps saying that the tests pass. Then the page asks which changes you saw. The agent is a script, and the page says so. Every output it shows is a real one.

[Decision 261](../../design/decisions.md#261-the-landing-page-is-its-own-demonstration) says why the page looks like this.

## The files

| Path | What it is |
|---|---|
| `index.html`, `404.html`, `llms.txt` | the words. A place such as `{{version}}` is filled by the build |
| `facts.ts`, `fragments.ts` | take the facts from README.md, docs/, `package.json` and `film/pilot.json` |
| `page/` | the source of the parts around the text. The visitor's browser runs these files |
| `law/` | the law of `page/`, with two script rules that read the syntax tree. `record.mjs` lays it down as `.lawcheck/`. Under that name here, Lawcheck would take it for the law of whoever works in this folder |
| `tests/page-test.js` | the nine tests of `page/`. `record.mjs` and test 2488 run them, not the runner of the repository |
| `edits.mjs` | the seven changes, the mend, the rule in prose and the small shop |
| `record.mjs`, `record.json` | makes each change in a temporary git repository, runs the tests and `lawcheck` there, and keeps what they printed |
| `stage/` | plays the story: `story.mjs` runs it, `slides.mjs` moves the slides, `panels.mjs` and `checks.mjs` hold what comes after the question, `tree.mjs` draws the tree |
| `build.mjs`, `check.mjs` | build the page and check the built folder |
| `play/` | plays the built page in two browsers |
| `public/` | the card, and the headers and redirects of the host |

## Change it

Run the commands in the dev container, at the root of the repository:

```sh
npm run build
npm --prefix site ci
npm --prefix site run build:landing
node site/landing/check.mjs site/landing/.vitepress/dist package.json
node --test tests/contract/landing*.test.ts
```

The build stops when a place has no fact, when a fact has no place, and when a file of `page/facts/` says something else than the repository.

It also stops when `record.json` names another version of Lawcheck, or was made from other files than the page has now. Then make the record again:

```sh
npm run build
node site/landing/record.mjs
```

That is part of every release ([CONTRIBUTING.md](../../CONTRIBUTING.md#before-a-release)). It makes and checks every change again with the Lawcheck of this checkout. It keeps the saved answers of the model and calls none.

`node site/landing/record.mjs --ask` asks the model again, with three calls. It needs a `claude` program that is signed in. You need it only after you change `page/parts/check.js`, `page/parts/machine.js`, `page/facts/product.js` or the rule in prose. Without `--ask`, `record.mjs` stops when a saved answer no longer fits.

## Play it through

I run `play/play.mjs` before each deploy of a changed page. It takes about 25 minutes for each browser, so it is no part of `npm test` and CI does not run it.

It plays the built folder in Chromium and in WebKit, on ten screens from 360 to 1920 pixels wide, and sends the headers of `vercel.json` with each file. It swipes gently, at a normal speed and in quick flicks, turns a wheel, pushes a trackpad and presses keys. It goes down to the question and once more, and then back up. Then it presses its way through every panel.

It looks at every frame, and it fails when:

- two texts overlap, or a sentence runs against a text at the edge
- a text for readers without JavaScript shows
- a sentence shows beside a panel, or anything of the story shows outside the frame
- one move makes no step, or more than one
- you can pass the question without a choice
- a part changes beside a sentence that stands still
- a turn of the phone or the tablet loses the slide
- whoever reads the plain part loses the place under a link to a section, after a reload, or when the scripts come late
- a screen reader hears a sentence that does not show
- a text in a panel is cut off, or a text on a phone is smaller than 13 pixels
- the browser reports an error, or the page asks another host

It needs Playwright, which stays out of this repository. Install it in an empty folder and run the script from there:

```sh
npm install playwright
npx playwright install chromium webkit
node <the repository>/site/landing/play/play.mjs                  # everything
node <the repository>/site/landing/play/play.mjs webkit 440x956   # one browser and one screen
```

Chromium gets real touches. Playwright has none for WebKit, so there the script scrolls as a swipe would. It cannot show how Safari on an iPhone snaps after a flick, or how its bar behaves. Only a phone can show that.

## Screens

The page has three layouts: wide, upright and phone. The rule that picks one stands twice, in `style.css` and in `stage/tree.mjs`, so change both.

On a phone every size is a share of the width of the screen. Safari can show a page at 75 %, and then a phone says that it is 587 pixels wide.

A screen lower than 560 pixels, such as a phone held sideways or a small window of a laptop, has no room for the story. It shows the first sentence and the plain part. The story goes on from the same place when there is room again.
