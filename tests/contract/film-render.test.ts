import { test } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GIT_ENV } from '../acceptance/helpers.ts';
import { ROOT, startProgram, testFolder } from '../harness/tool.ts';
import { runsOf } from '../../film/check.mjs';
import { build } from '../../film/build.mjs';
import { readEdit } from '../../film/edit.mjs';
import { joinWav, sentenceSpans, voiceKey, voiceProblems, wavSeconds } from '../../film/voice.mjs';
import { fromFolder, heroLine, heroUrl, HERO_TEXT, loopLine, loopUrl, publish, readmeWith } from '../../film/publish.mjs';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function silence(seconds: number): Buffer {
  const rate = 8000;
  const data = Buffer.alloc(Math.round(seconds * rate) * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

test('test 1059: a chapter\'s build mixes the voice of each narrated frame from its start, its sentences joined by one pause, and a voice spoken from other words, a missing voice and a voice longer than its frame are each refused', () => {
  const folder = testFolder('lawcheck-film-');
  try {
    const edit = readEdit(ROOT);
    const voice = join(folder.dir, 'voice');
    const segments: Record<string, { key: string }> = {};
    for (const chapter of edit.chapters) {
      mkdirSync(join(voice, chapter.page), { recursive: true });
      for (const segment of chapter.timeline) {
        writeFileSync(join(voice, chapter.page, `${segment.id}.wav`), silence(1));
        segments[`${chapter.page}/${segment.id}`] = { key: voiceKey(edit, segment) };
      }
    }
    writeFileSync(join(voice, 'voice.json'), JSON.stringify({ segments }));
    assert.equal(wavSeconds(silence(2.5)), 2.5);
    assert.equal(wavSeconds(joinWav([silence(1), silence(0.5), silence(0.25)], 0.5)), 2.75);
    assert.deepEqual(voiceProblems(edit, voice), []);
    build(join(folder.dir, 'dist'), ROOT, voice);
    const index = readFileSync(join(folder.dir, 'dist', 'quick-start', 'index.html'), 'utf8');
    assert.ok(index.includes('<audio id="voice-q1" class="clip" src="assets/voice/q1.wav" data-start="0.4" data-duration="1.00" data-track-index="4" data-volume="1"></audio>'), index);
    assert.ok(index.includes('<audio id="voice-q2" class="clip" src="assets/voice/q2.wav" data-start="5.5" data-duration="1.00" data-track-index="4" data-volume="1"></audio>'), index);
    assert.equal(readFileSync(join(folder.dir, 'dist', 'quick-start', 'assets', 'voice', 'q1.wav')).length, silence(1).length);
    assert.ok(!readFileSync(join(folder.dir, 'dist', 'loop', 'index.html'), 'utf8').includes('<audio'));
    segments['quick-start/q2'] = { key: voiceKey({ ...edit, voice: { ...edit.voice, speed: 2 } }, edit.chapters[0].timeline[1]) };
    writeFileSync(join(voice, 'voice.json'), JSON.stringify({ segments }));
    writeFileSync(join(voice, 'quick-start', 'q7.wav'), silence(4));
    rmSync(join(voice, 'quick-start', 'q3.wav'));
    const problems = [
      'the voice of quick-start q2 was spoken from other words or settings; node film/voice.mjs speaks it again',
      'the narration of quick-start q3 has no voice; node film/voice.mjs speaks it',
      'the voice of quick-start q7 lasts 4.00 s, and its frame leaves it 2.50 s',
    ];
    assert.deepEqual(voiceProblems(edit, voice), problems);
    assert.throws(() => build(join(folder.dir, 'dist'), ROOT, voice), { message: problems.join('\n') });
  } finally {
    folder.remove();
  }
});

function sound(seconds: number): Buffer {
  const wav = silence(seconds);
  for (let at = 44; at < wav.length; at += 2) wav.writeInt16LE(1000, at);
  return wav;
}

function cuesOfVtt(text: string): { start: number; end: number; text: string }[] {
  const seconds = (stamp: string): number => {
    const [h, m, s] = stamp.split(':');
    return Number(h) * 3600 + Number(m) * 60 + Number(s);
  };
  return text.trim().split('\n\n').slice(1).map((block) => {
    const [times, ...lines] = block.split('\n');
    const [start, end] = times.split(' --> ');
    return { start: seconds(start), end: seconds(end), text: lines.join('\n') };
  });
}

function subtitleProblems(edit: ReturnType<typeof readEdit>, dist: string): string[] {
  const problems: string[] = [];
  for (const chapter of edit.chapters) {
    const said: string[] = chapter.timeline.flatMap((segment: { narration?: { text: string }[] }) => (segment.narration ?? []).map((line) => line.text));
    const shown = cuesOfVtt(readFileSync(join(dist, chapter.page, `${chapter.page}.vtt`), 'utf8')).map((cue) => cue.text);
    for (let at = 0; at < Math.max(said.length, shown.length); at++) {
      if (said[at] !== shown[at]) problems.push(`${chapter.page}, cue ${at + 1}: the narration says ${JSON.stringify(said[at])}, the subtitle shows ${JSON.stringify(shown[at])}`);
    }
  }
  return problems;
}

type Edit = ReturnType<typeof readEdit>;

const near = (a: number, b: number): void => assert.ok(Math.abs(a - b) < 2e-3, `${a} is not ${b}`);

function plainSubtitles(edit: Edit, plain: string): void {
  build(plain, ROOT);
  assert.deepEqual(subtitleProblems(edit, plain), []);
  for (const chapter of edit.chapters) {
    const cues = cuesOfVtt(readFileSync(join(plain, chapter.page, `${chapter.page}.vtt`), 'utf8'));
    assert.equal(cues.length, chapter.timeline.reduce((sum: number, segment: { narration?: unknown[] }) => sum + (segment.narration ?? []).length, 0), chapter.page);
    let from = 0;
    for (const cue of cues) {
      assert.ok(cue.start >= from - 1e-9 && cue.end > cue.start, `${chapter.page}: ${cue.text} runs ${cue.start} to ${cue.end} after ${from}`);
      from = cue.end;
    }
    for (const segment of chapter.timeline) {
      const inside = cues.filter((cue) => segment.narration.some((line: { text: string }) => line.text === cue.text));
      assert.ok(inside.every((cue) => cue.start >= segment.start + edit.voice.lead - 1e-3 && cue.end <= segment.end - edit.voice.tail + 1e-3), `${chapter.page} ${segment.id}`);
    }
  }
}

function spokenSubtitles(edit: Edit, dir: string): string {
  const voice = join(dir, 'voice');
  const segments: Record<string, { key: string }> = {};
  for (const chapter of edit.chapters) {
    mkdirSync(join(voice, chapter.page), { recursive: true });
    for (const segment of chapter.timeline) {
      writeFileSync(join(voice, chapter.page, `${segment.id}.wav`), joinWav(segment.narration.map((_: unknown, index: number) => sound(0.2 + 0.05 * index)), edit.voice.pause));
      segments[`${chapter.page}/${segment.id}`] = { key: voiceKey(edit, segment) };
    }
  }
  writeFileSync(join(voice, 'voice.json'), JSON.stringify({ segments }));
  assert.deepEqual(voiceProblems(edit, voice), []);
  const spoken = join(dir, 'spoken');
  build(spoken, ROOT, voice);
  assert.deepEqual(subtitleProblems(edit, spoken), []);
  const first = edit.chapters[0].timeline[0];
  const cues = cuesOfVtt(readFileSync(join(spoken, 'quick-start', 'quick-start.vtt'), 'utf8'));
  const at = first.start + edit.voice.lead;
  near(cues[0].start, at);
  near(cues[0].end, at + 0.2);
  near(cues[1].start, at + 0.2 + edit.voice.pause);
  near(cues[1].end, at + 0.2 + edit.voice.pause + 0.25);
  return spoken;
}

function sentenceSpanCases(pause: number): void {
  const padded = joinWav([joinWav([silence(0.05), sound(0.3), silence(0.05)], 0), joinWav([silence(0.05), sound(0.2), silence(0.05)], 0)], pause);
  const spans = sentenceSpans(padded, 2, pause);
  near(spans[0].start, 0);
  near(spans[0].end, 0.35);
  near(spans[1].start, 0.45 + pause);
  near(spans[1].end, 0.7 + pause);
  const breath = joinWav([joinWav([sound(0.3), silence(pause / 2), sound(0.3)], 0), sound(0.4)], pause);
  near(sentenceSpans(breath, 2, pause)[0].end, 0.6 + pause / 2);
  near(sentenceSpans(breath, 2, pause)[1].start, 0.6 + pause * 1.5);
  const hold = joinWav([joinWav([sound(0.3), silence(pause + 0.1), sound(0.3)], 0), sound(0.4)], pause);
  assert.equal(sentenceSpans(hold, 2, pause), undefined, 'a pause inside a sentence as long as the one between sentences is not taken for a sentence break');
}

function changedSubtitles(edit: Edit, spoken: string): void {
  const other = clone(edit);
  other.chapters[0].timeline[0].narration[0].text = 'Lawcheck installs with two npm commands.';
  assert.equal(subtitleProblems(other, spoken).length, 1);
  other.chapters[0].timeline[0].narration.reverse();
  assert.equal(subtitleProblems(other, spoken).length, 2);
  other.chapters[0].timeline[0].narration.pop();
  assert.ok(subtitleProblems(other, spoken).length >= 2);
}

test('test 1070: the subtitles of each chapter are the narrated sentences of film/edit.json, in their order and as written, each cue inside its frame and, with the voice, from where its sentence starts to where it ends, and a changed, a missing or a swapped sentence is told', () => {
  const folder = testFolder('lawcheck-film-');
  try {
    const edit = readEdit(ROOT);
    plainSubtitles(edit, join(folder.dir, 'plain'));
    const spoken = spokenSubtitles(edit, folder.dir);
    sentenceSpanCases(edit.voice.pause);
    changedSubtitles(edit, spoken);
  } finally {
    folder.remove();
  }
});

test('test 1054: control, the runs of Lawcheck that node film/check.mjs compares with the film are all alive at once, so the check takes the time of its slowest run and not the sum of all of them', async () => {
  const folder = testFolder('lawcheck-film-overlap-');
  try {
    const log = join(folder.dir, 'alive.log');
    writeFileSync(log, '');
    const cli = join(folder.dir, 'barrier.mjs');
    const script = [
      "import { appendFileSync, readFileSync } from 'node:fs';",
      "const [log, count] = process.argv.slice(2);",
      "appendFileSync(log, `${Date.now()}\\n`);",
      "const alive = () => readFileSync(log, 'utf8').split('\\n').filter((line) => line !== '');",
      "const until = Number(alive()[0]) + 10000;",
      "while (alive().length < Number(count) && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 10));",
      "process.stdout.write(alive().length >= Number(count) ? 'together\\n' : 'alone\\n');",
    ];
    writeFileSync(cli, `${script.join('\n')}\n`);
    const edit = clone(readEdit(ROOT));
    const count = Object.keys(edit.runs).length;
    for (const run of Object.values(edit.runs) as { args: string[] }[]) run.args = [log, String(count)];
    const runs = await runsOf(ROOT, edit, cli);
    assert.deepEqual([...runs.values()].map((run) => run.output), Array(count).fill('together\n'));
  } finally {
    folder.remove();
  }
});

test('test 1092: node film/render.mjs --only <page> --voice renders that page while the voice of another chapter is stale, and refuses while the voice of that page is stale', async () => {
  const folder = testFolder('lawcheck-film-');
  try {
    for (const path of ['film', 'brand', 'docs', 'README.md', 'package.json']) cpSync(join(ROOT, path), join(folder.dir, path), { recursive: true, filter: (from) => !/[\\/]film[\\/]dist$/.test(from) });
    writeFileSync(join(folder.dir, 'film', 'check.mjs'), '');
    const edit = readEdit(ROOT);
    const voice = join(folder.dir, 'voice');
    const segments: Record<string, { key: string }> = {};
    for (const chapter of edit.chapters) {
      mkdirSync(join(voice, chapter.page), { recursive: true });
      for (const segment of chapter.timeline) {
        writeFileSync(join(voice, chapter.page, `${segment.id}.wav`), silence(1));
        segments[`${chapter.page}/${segment.id}`] = { key: voiceKey(edit, segment) };
      }
    }
    const calls = join(folder.dir, 'calls.txt');
    const fake = join(folder.dir, 'hyperframes.mjs');
    writeFileSync(fake, "import { appendFileSync, writeFileSync } from 'node:fs';\nappendFileSync(process.env.FAKE_CALLS, `${process.cwd()}\\n`);\nwriteFileSync(process.argv[process.argv.indexOf('-o') + 1], 'x');\n");
    const render = (page: string) => startProgram([join(folder.dir, 'film', 'render.mjs'), '--draft', '--out', join(folder.dir, 'out'), '--only', page, '--voice', voice], folder.dir, { ...GIT_ENV, LAWCHECK_FILM_PRIVATE: ' , ', HYPERFRAMES_CLI: `node ${fake}`, FAKE_CALLS: calls }, { outside: [/^calls\.txt$/, /^out(\/|$)/, /^film\/dist(\/|$)/] }).ended;
    segments['ci/c1'] = { key: 'spoken from other words' };
    rmSync(join(voice, 'forbid-a-use', 'f2.wav'));
    writeFileSync(join(voice, 'voice.json'), JSON.stringify({ segments }));
    const own = await render('quick-start');
    assert.ok(!own.stderr.includes('voice'), own.stderr);
    assert.ok(own.stderr.includes('film/render.mjs: ffmpeg '), own.stderr);
    assert.deepEqual(readFileSync(calls, 'utf8').trim().split('\n').map((line) => line.replaceAll('\\', '/').split('/').slice(-2).join('/')), ['dist/quick-start']);
    rmSync(calls);
    const other = await render('ci');
    assert.equal(other.code, 2);
    assert.equal(other.stderr, 'film/render.mjs: the voice of ci c1 was spoken from other words or settings; node film/voice.mjs speaks it again\n');
    assert.ok(!existsSync(calls));
  } finally {
    folder.remove();
  }
});

function readmeOfNoRelease(): string {
  const committed = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const listed = JSON.parse(readFileSync(join(ROOT, 'film', 'published.json'), 'utf8')) as { loop: { release: string } | null; hero?: { release: string } | null };
  const anyImage = /https:\/\/github\.com\/krzysztofdudek\/Lawcheck\/releases\/download\/[^/\s)]+\/(?:loop|hero)\.gif/g;
  const shownLine = listed.hero ? heroLine(listed.hero.release) : listed.loop ? loopLine(listed.loop.release) : null;
  if (shownLine === null) assert.deepEqual(committed.match(anyImage) ?? [], [], 'README.md shows no image while film/published.json names none');
  else assert.ok(committed.startsWith(`# Lawcheck\n\n${shownLine}\n\n`), 'README.md shows, under its heading, the image line of the release that film/published.json names');
  const readme = shownLine === null ? committed : committed.replace(`${shownLine}\n\n`, '');
  assert.ok(readme.startsWith('# Lawcheck\n\n') && !anyImage.test(readme));
  assert.ok(!/\b\d+(\.\d+)?\s*%|\b(?:always|never|every agent)\b/i.test(HERO_TEXT) && HERO_TEXT.includes('In my pilot') && HERO_TEXT.includes('8 of 20 sessions'), 'the text of the hero claims nothing beyond the pilot');
  return readme;
}

type Hashed = { name: string; sha256: string; bytes: number };

function publishBench(root: string, release: string, readme: string) {
  const file = (name: string, text: string): Hashed => {
    writeFileSync(join(release, name), text);
    return { name, sha256: createHash('sha256').update(text).digest('hex'), bytes: Buffer.byteLength(text) };
  };
  return {
    root,
    release,
    loop: { seconds: 28.9, files: { mp4: file('loop.mp4', 'mp4'), webm: file('loop.webm', 'webm'), gif: file('loop.gif', 'gif') } },
    hero: { seconds: 55, files: { gif: file('hero.gif', 'hero') } },
    chapter: { page: 'ci', number: 5, seconds: 55, transcript: ['The job runs.'], files: { mp4: file('ci.mp4', 'video'), vtt: file('ci.vtt', 'WEBVTT'), jpg: file('ci.jpg', 'still') } },
    list: (entries: object) => writeFileSync(join(release, 'chapters.json'), JSON.stringify(entries)),
    withImage: (line: string) => `# Lawcheck\n\n${line}\n\n${readme.slice('# Lawcheck\n\n'.length)}`,
    publishAs: (version: string) => publish(root, version, fromFolder(release), `the release ${version}`),
  };
}

type PublishBench = ReturnType<typeof publishBench>;

async function publishedReleases(p: PublishBench): Promise<unknown> {
  const { root, loop, hero, chapter, list, withImage, publishAs } = p;
  list({ chapters: [chapter], loop });
  const before = await publishAs('v9.9.8');
  assert.deepEqual(before, { chapters: [{ ...chapter, release: 'v9.9.8' }], loop: { ...loop, release: 'v9.9.8' }, hero: null });
  assert.equal(loopLine('v9.9.8'), `[![Claude Code imports the HTTP handlers into the business logic, and the tests pass. Lawcheck names the line.](${loopUrl('v9.9.8')})](https://chrisdudek.com/toolbox/lawcheck)`);
  assert.equal(readFileSync(join(root, 'README.md'), 'utf8'), withImage(loopLine('v9.9.8')), 'a release with no hero puts its loop under the heading, and nothing else of README.md changes');

  list({ chapters: [chapter], loop, hero });
  const published = await publishAs('v9.9.9');
  assert.deepEqual(published, { chapters: [{ ...chapter, release: 'v9.9.9' }], loop: { ...loop, release: 'v9.9.9' }, hero: { ...hero, release: 'v9.9.9' } });
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'film', 'published.json'), 'utf8')), published);
  assert.equal(heroLine('v9.9.9'), `[![${HERO_TEXT}](${heroUrl('v9.9.9')})](https://chrisdudek.com/toolbox/lawcheck)`);
  assert.equal(readFileSync(join(root, 'README.md'), 'utf8'), withImage(heroLine('v9.9.9')), 'a release with a hero replaces the line of the loop with the line of the hero');
  await publishAs('v9.9.10');
  assert.equal(readFileSync(join(root, 'README.md'), 'utf8'), withImage(heroLine('v9.9.10')), 'a README.md that shows the hero is pointed at the new release');
  list({ chapters: [], hero });
  assert.deepEqual((await publishAs('v9.9.9')).loop, null, 'a release may hold the hero and no loop');
  list({ chapters: [chapter], loop, hero });
  assert.deepEqual(await publishAs('v9.9.9'), published);
  return published;
}

async function refusedReleases(p: PublishBench, published: unknown): Promise<void> {
  const { root, release, hero, chapter, list, withImage, publishAs } = p;
  writeFileSync(join(release, 'ci.vtt'), 'WEBVTT changed');
  await assert.rejects(publishAs('v9.9.9'), { message: `ci.vtt of the release v9.9.9 has 14 bytes and the hash ${createHash('sha256').update('WEBVTT changed').digest('hex')}, and its chapters.json names 6 bytes and ${chapter.files.vtt.sha256}` });
  rmSync(join(release, 'ci.vtt'));
  await assert.rejects(publishAs('v9.9.9'), { message: 'the release v9.9.9 holds no ci.vtt' });
  rmSync(join(release, 'hero.gif'));
  list({ chapters: [], hero });
  await assert.rejects(publishAs('v9.9.9'), { message: 'the release v9.9.9 holds no hero.gif' });
  list({ chapters: [chapter] });
  await assert.rejects(publishAs('v9.9.9'), { message: 'the chapters.json of the release v9.9.9 holds no hero and no loop, one of which the README shows: render them with node film/render.mjs, which lists them beside the chapters' });
  rmSync(join(release, 'chapters.json'));
  await assert.rejects(publishAs('v9.9.9'), { message: 'the release v9.9.9 holds no chapters.json, the list that node film/render.mjs writes' });
  assert.throws(() => readmeWith('Lawcheck\n', 'v9.9.9'), { message: 'README.md does not start with the heading "# Lawcheck", under which the release step puts the image' });
  assert.throws(() => readmeWith(`${loopUrl('v1')} ${heroUrl('v2')}`, 'v9.9.9'), { message: 'README.md names the hero or the loop 2 times, and the release step points one address at it' });
  assert.throws(() => readmeWith(`# Lawcheck\n\nSee ${heroUrl('v1')}.\n`, 'v9.9.9'), { message: `line 3 of README.md names ${heroUrl('v1')} and is not the image line the release step writes` });
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'film', 'published.json'), 'utf8')), published, 'a refused run writes nothing');
  assert.equal(readFileSync(join(root, 'README.md'), 'utf8'), withImage(heroLine('v9.9.9')), 'a refused run leaves README.md as it was');
}

test('test 1351: README.md shows the image only of the release that film/published.json names, the hero once a release holds it and the loop of a release before it; node film/publish.mjs fills film/published.json with the hero, the loop and the chapters of a release, each file checked against the list that film/render.mjs wrote, puts the image under the heading of a README.md that shows none and replaces the image line of one that shows one; a missing file, a changed file, a list with no hero and no loop, a README with no heading, one with two images and one whose image line was rewritten are each refused', async () => {
  const folder = testFolder('lawcheck-publish-');
  try {
    const root = join(folder.dir, 'repository');
    const release = join(folder.dir, 'release');
    mkdirSync(join(root, 'film'), { recursive: true });
    mkdirSync(release);
    const readme = readmeOfNoRelease();
    writeFileSync(join(root, 'README.md'), readme);
    writeFileSync(join(root, 'film', 'published.json'), '{ "chapters": [], "loop": null }\n');
    const p = publishBench(root, release, readme);
    const published = await publishedReleases(p);
    await refusedReleases(p, published);
  } finally {
    folder.remove();
  }
});
