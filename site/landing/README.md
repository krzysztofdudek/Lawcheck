# The landing page

This folder is the page at `chrisdudek.com/toolbox/lawcheck`, served from lawcheck.dev. It is plain HTML and CSS, with two short scripts, one for the copy buttons and one that [counts the visits](#count-the-visits). It has no framework, and it asks no other host for anything.

The first screen says what the tool does: you write a rule, your agent breaks it, Lawcheck stops it. The rest of the page is for a reader who wants to know more. [Decision 262](../../design/decisions.md#262-the-first-screen-of-the-landing-page-says-what-the-tool-does) says why the page looks like this.

## Where the page is served

chrisdudek.com is the author's own site, and its address of this page is the canonical one. The source of that site is a separate repository, and it holds two rewrites for the page:

```ts
{ source: '/toolbox/lawcheck', destination: 'https://lawcheck.dev/toolbox/lawcheck' },
{ source: '/toolbox/lawcheck/:path+', destination: 'https://lawcheck.dev/toolbox/lawcheck/:path+' },
```

There are two because one rule with `:path*` would ask lawcheck.dev for the bare path with a slash at the end. A rewrite is no redirect. The server of chrisdudek.com reads the page from lawcheck.dev, and the reader stays on chrisdudek.com. A deploy of the landing page therefore changes what that address shows, and chrisdudek.com needs no deploy of its own.

`/` of lawcheck.dev redirects to the page with a 307, the line `permanent` of its rule in `public/vercel.json`. `/sitemap.xml` redirects to the sitemap under the path, and every old path of the documentation lands on its page in one step. Every other file of lawcheck.dev answers as it did before. Its `robots.txt` names no sitemap.

For the rewrite to work, these things must stay true here:

- The build puts the page at `toolbox/lawcheck/index.html`, with its fonts, icons, card, `llms.txt`, `sitemap.xml` and the files of the tutorial under the same folder.
- Every address the page and `404.html` load or link starts with `/toolbox/lawcheck`, or names a whole other host. The page lives without a slash at its end, because chrisdudek.com redirects an address with one, so a relative address would point at `/toolbox/`.
- One address lies outside on purpose: `/_vercel/insights/script.js`. chrisdudek.com answers it, so a visit there counts in the statistics of that site.
- lawcheck.dev redirects and rewrites nothing at `/toolbox/lawcheck` or below it, or a visit would go in a circle. For the same reason `public/vercel.json` sets neither `trailingSlash` nor `cleanUrls`: chrisdudek.com may ask for the page with a slash at the end, and both forms must answer with the page. Test 2508 holds that.
- On chrisdudek.com the six security headers of that site arrive in place of ours, so there the page and the documentation run under the Content-Security-Policy of chrisdudek.com. On the old hosts they run under our own, and only `public/vercel.json` of lawcheck.dev sets a policy. Whatever they load has to fit both, so the page asks no other host for anything.

A missing address below `/toolbox/lawcheck` gets the 404 page of lawcheck.dev.

The path stands in `../theme/address.mjs`. When it changes, change it there and in `public/vercel.json`, `404.html`, README.md, CONTRIBUTING.md, `homepage` of `package.json` and of the three plugin manifests, `film/hero.mjs`, `film/publish.mjs`, `src/output/docs.ts`, `src/output/sarif.ts`, this file and the tests that name it.

Each of the two builds publishes its own sitemap, with addresses on chrisdudek.com alone, and the `robots.txt` of chrisdudek.com names both:

```
Sitemap: https://chrisdudek.com/toolbox/lawcheck/sitemap.xml
Sitemap: https://chrisdudek.com/toolbox/lawcheck/docs/sitemap.xml
```

A move goes in this order, because a redirect to an address that does not answer yet leads to a 404: lawcheck.dev and docs.lawcheck.dev answer at the new addresses, then chrisdudek.com takes the four rewrites below, then both hosts switch to redirecting. A release deploys this folder by itself, so check the new addresses before you merge a change of them.

## The documentation

The documentation lives at chrisdudek.com/toolbox/lawcheck/docs. It keeps its own host and deploy, docs.lawcheck.dev, and is built under `/toolbox/lawcheck/docs`. chrisdudek.com serves it by two more rewrites. The four stand in this order, because the rule below the page's path takes everything under `/toolbox/lawcheck`:

```ts
{ source: '/toolbox/lawcheck/docs', destination: 'https://docs.lawcheck.dev/toolbox/lawcheck/docs' },
{ source: '/toolbox/lawcheck/docs/:path+', destination: 'https://docs.lawcheck.dev/toolbox/lawcheck/docs/:path+' },
{ source: '/toolbox/lawcheck', destination: 'https://lawcheck.dev/toolbox/lawcheck' },
{ source: '/toolbox/lawcheck/:path+', destination: 'https://lawcheck.dev/toolbox/lawcheck/:path+' },
```

- Every link and asset of a page starts with `/toolbox/lawcheck/docs`. The check of the built documentation holds that. A link to a page beside it starts at the root of the site, because chrisdudek.com serves the first page without a slash at its end.
- docs.lawcheck.dev redirects every address outside `/toolbox/lawcheck/docs` to its page under `https://chrisdudek.com`, in one step (`../docs-vercel.mjs`, where one line makes these redirects permanent). It redirects nothing under that path out of it, or a visit would go in a circle. For the same reason it sets neither `trailingSlash` nor `cleanUrls`. Test 2511 holds that. Its `robots.txt` stays and names no sitemap.
- Its one `404.html` is that of the documentation.

`lawcheck docs <topic>` prints the Markdown of `docs/`, and the pages are built from those files.

## The bars and the footer

The page, the documentation and both 404 pages carry the site bar, the bar of Lawcheck and the footer of chrisdudek.com ([decision 269](../../design/decisions.md#269-the-page-and-the-documentation-carry-the-bars-and-the-footer-of-chrisdudekcom)). The site chrisdudek.com is where that text comes from: `../theme/bars/` copies its markup and styles word for word. To take a new version, copy all four files, set `VERSION` in `../theme/bars.mjs`, and add the row of that version to `tests/contract/site-bars.test.ts`. What these pages need on top goes into their own styles, never into the copied ones.

The first screen is fitted to the window. Its sizes count with `--svh` in `style.css`, a hundredth of what the two bars leave of the window, where they would count with `svh`.

## The files

| Path | What it is |
|---|---|
| `index.html`, `404.html`, `llms.txt` | the words. The build fills a place such as `{{version}}` |
| `facts.ts`, `fragments.ts` | take the facts and the example from README.md, docs/, `package.json` and `film/pilot.json` |
| `parts.mjs` | draws the pieces made of facts: the example, the commands with their copy buttons, the choice of an agent, the tutorial |
| `head.mjs` | the head of the page and its structured data |
| `words.mjs`, `words.json`, `date.mjs` | the day the words last changed, how the text is set, and the questions |
| `style.css`, `page.js` | the look, and the script of the copy buttons. The build puts both into the page |
| `build.mjs`, `check.mjs`, `check-data.mjs` | build the page and check the built folder |
| `layout/` | says what the page is made of, for the script that looks at every screen |
| `public/` | the card, the pictures of README.md, and the headers and redirects of the host |

The colors are the palette `poster` of `brand/tokens.json`. The documentation has the same look, so what both sites use lies in `site/theme/`: the fonts, the marks in what Lawcheck prints, and the script that looks at every screen. The card is `public/og.png`, a picture of what `site/theme/og.mjs` prints ([decision 177](../../design/decisions.md#177-the-landing-page-deploys-to-vercel-from-the-released-commit-and-the-card-is-a-picture-made-by-hand)). `public/story.png` and `public/story-tall.png`, the picture at the top of the repository's README.md on a wide screen and on a phone, are pictures of what `site/theme/story.mjs wide` and `tall` print, taken at 1280 and 800 pixels wide and twice the scale.

## Change it

Run the commands in the dev container, at the root of the repository:

```sh
npm run build
npm --prefix site ci
npm --prefix site run build:landing
node site/landing/check.mjs site/landing/.vitepress/dist package.json
node --test tests/contract/landing*.test.ts
```

The build stops when a place has no fact and when a fact has no place.

After you change a word, write the day into `words.json`:

```sh
node site/landing/date.mjs
```

A change of README.md or docs/ can change the page too, because the page repeats some of their sentences. The check then fails and names the same command.

The word "may" in the headline stands only in `style.css`. Leave it out of `index.html`: a search engine and a screen reader would read "may must".

## Count the visits

Both sites count their visits with Vercel Web Analytics. `../theme/visits.mjs` puts one script into the head of every page, the 404 pages too. On lawcheck.dev, docs.lawcheck.dev, chrisdudek.com and the previews on vercel.app it loads `/_vercel/insights/script.js`, which Vercel answers on the same host. On any other host it loads nothing, so a build on a machine asks for no file that is missing. The check of each site runs that script on both kinds of host.

The script of Vercel sends the address of the page, and on the first page the address the reader came from. The `lawcheck` program itself sends nothing about its use.

## Look at every screen

I run `layout/layout.mjs` before each deploy of a changed page. It opens the built page and the 404 page on 26 screens, from 320 to 2560 pixels wide, upright and on the side. It does so in Chromium, WebKit and Firefox, with the headers of `vercel.json`. It opens every question and every tab.

It fails on any of these:

- two texts overlap, or a text is cut off or runs out of its field
- the page scrolls sideways
- the browser reports an error, or the page asks another host

It also names these, and fails when more than one screen in ten has one:

- the headline and the three fields do not fit the first screen
- one short word, of 15 characters or fewer, stands alone in the last line of a text
- a field is more than 40 percent empty
- a text is smaller than 14 pixels, or a button smaller than 44

WebKit on Linux does not apply the optical sizes of Inter, so large text comes out wider there than in Safari, Chromium and Firefox. In WebKit on Linux the script therefore sets the optical size of every text in Inter to its letter size, between 14 and 32. It leaves out the shared bars and the footer, which turn optical sizes off.

It needs Playwright, which stays out of this repository. Install it in an empty folder and run the script from there:

```sh
npm install playwright
npx playwright install chromium webkit firefox
node <the repository>/site/landing/layout/layout.mjs                  # everything
node <the repository>/site/landing/layout/layout.mjs webkit 820x1180  # one browser and one screen
node <the repository>/site/.vitepress/layout.mjs                      # the documentation
```

The documentation has a run of its own, because it has other pieces. It looks at one page of each kind, and at the open menu, the open list of headings and the search. Build it first with `npm --prefix site run build` and `node site/docs-vercel.mjs site/.vitepress/dist docs/topics.json`.

A script misses what is ugly, so I look at the page as well. A phone in the hand shows more than either: how the bar of the browser moves, and how the page feels under a thumb.
