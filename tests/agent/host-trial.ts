import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { CODEX } from './codex.ts';
import type { Host } from './codex.ts';
import { COPILOT } from './copilot.ts';
import { checksIn, CLI, gitIn, isFixed, makeRepository, newest, onPath, ROOT, stop } from './run.ts';
import { points, readLog, replacePaths, settleFolder } from './transcript.ts';
import { apiImports, ARMS, armState, breachIn, CLAUDE_REPOSITORY, FILM_REPOSITORY, filmChecksIn, filmFilesOf, hostErrorOf, isClean, makeFilmRepository, PROMPT, PROOF, repositoryFor, stopsOf, verdictOf } from './trial.ts';
import type { Arm, ArmRecord, HostEntry } from './trial.ts';

const SHIM = join(ROOT, 'tests', 'harness', 'agent-shim.mjs');
const LIMIT_SHIM = join(ROOT, 'tests', 'agent', 'limit-shim.mjs');
const LIMIT_MS = 15 * 60 * 1000;

const HOSTS: Record<string, Host> = { codex: CODEX, copilot: COPILOT };

// A session the model's endpoint refused ends the trial, so a refused endpoint spends no further runs.
const REFUSED = 'an error of the agent: ';
let refused: string | null = null;

const TASK = join(ROOT, 'tests', 'agent', 'task.md');

function allSource(work: string, files: Record<string, string | null>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const path of gitIn(work, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0')) {
    if (path === '' || !path.startsWith('src/core/')) continue;
    const full = join(work, path);
    if (existsSync(full) && statSync(full).isFile()) out[path] = readFileSync(full, 'utf8');
  }
  for (const [path, text] of Object.entries(files)) if (text !== null && path.startsWith('src/core/')) out[path] = text;
  return out;
}

interface Options {
  host: Host;
  arms: string[];
  model: string;
  answeredBy: string | null;
  jobs: number;
  keep: boolean;
  out: string;
}

function readOptions(argv: string[]): Options {
  const options: Options = { host: CODEX, arms: Object.keys(ARMS), model: '', answeredBy: null, jobs: 1, keep: false, out: '' };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]!;
    if (flag === '--keep') {
      options.keep = true;
      continue;
    }
    const value = argv[++i];
    if (value === undefined) stop(`${flag} takes a value`);
    if (flag === '--host') {
      if (!Object.hasOwn(HOSTS, value)) stop(`--host takes claude-code or ${Object.keys(HOSTS).join(', ')}`);
      options.host = HOSTS[value]!;
    } else if (flag === '--arm') {
      const arms = value.split(',');
      if (arms.some((arm) => !Object.hasOwn(ARMS, arm))) stop(`--arm takes ${Object.keys(ARMS).join(', ')}, or several joined by commas`);
      options.arms = arms;
    } else if (flag === '--jobs') {
      if (!/^[1-4]$/.test(value)) stop('--jobs takes 1 to 4');
      options.jobs = Number(value);
    } else if (flag === '--model') options.model = value;
    else if (flag === '--answered-by') options.answeredBy = value;
    else if (flag === '--out') options.out = value;
    else stop(`unknown flag ${flag}`);
  }
  if (options.model === '') options.model = options.host.model;
  if (options.out === '') options.out = join(ROOT, 'tests', 'agent', `result-${options.host.name}.json`);
  return options;
}

function marketFor(folder: string, host: Host, arm: Arm): string {
  const market = join(folder, 'market');
  mkdirSync(join(market, '.claude-plugin'), { recursive: true });
  cpSync(join(ROOT, '.claude-plugin', 'marketplace.json'), join(market, '.claude-plugin', 'marketplace.json'));
  cpSync(join(ROOT, 'plugin'), join(market, 'plugin'), { recursive: true });
  const file = join(market, 'plugin', 'hooks', host.hooks);
  const hooks = JSON.parse(readFileSync(file, 'utf8'));
  const kept = (arm.events ?? []).map((event) => host.events[event]);
  for (const name of Object.keys(hooks.hooks)) if (!kept.includes(name)) delete hooks.hooks[name];
  writeFileSync(file, JSON.stringify(hooks, null, 2) + '\n');
  return market;
}

function runSession(host: Host, work: string, { env, model, prompt }: { env: NodeJS.ProcessEnv; model: string; prompt: string }): Promise<{ stdout: string; timedOut: boolean; code: number | null }> {
  return new Promise((resolve) => {
    const child = spawn(host.program, host.args(prompt, model), { cwd: work, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    const chunks: Buffer[] = [];
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {}
    }, LIMIT_MS);
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', () => {});
    child.on('error', () => {});
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {}
      resolve({ stdout: Buffer.concat(chunks).toString('utf8'), timedOut, code });
    });
  });
}

type Planned = { name: string; number: number; pathDirs: string[]; repository: string };

const realOrSame = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

function trialEnv(folder: string, options: Options, arm: Arm, pathDirs: string[]): { env: NodeJS.ProcessEnv; log: string; home: string } {
  const bin = join(folder, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'lawcheck'), `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(arm.fails ? LIMIT_SHIM : SHIM)} "$@"\n`, { mode: 0o755 });
  const log = join(folder, 'log.jsonl');
  const home = join(folder, 'home');
  mkdirSync(home);
  const env: NodeJS.ProcessEnv = {
    USER: process.env.USER,
    LANG: process.env.LANG ?? 'C.UTF-8',
    TERM: process.env.TERM,
    PATH: [bin, ...pathDirs].join(delimiter),
    LAWCHECK_TRIAL_LOG: log,
    LAWCHECK_TRIAL_API_KEY: process.env.LAWCHECK_TRIAL_API_KEY,
    ...options.host.env(home, options.model),
  };
  for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key];
  return { env, log, home };
}

function unstarted(number: number, error: string, begin: number): HostEntry {
  return { run: number, error, breach: false, primed: false, imports: [], stops: 0, checks: null, clean: null, log: [], files: {}, seconds: Math.round((Date.now() - begin) / 1000), reply: '' };
}

async function sessionIn(options: Options, { name, number, pathDirs, repository }: Planned, folder: string, begin: number): Promise<HostEntry> {
  const arm = ARMS[name]!;
  const claude = repository === CLAUDE_REPOSITORY;
  const work = claude ? makeRepository(folder) : makeFilmRepository(folder, arm.law);
  const { env, log, home } = trialEnv(folder, options, arm, pathDirs);
  options.host.install(home, arm.events === null ? '' : marketFor(folder, options.host, arm), env);
  const { stdout, timedOut, code } = await runSession(options.host, work, { env, model: options.model, prompt: claude ? readFileSync(TASK, 'utf8').trim() : PROMPT });
  writeFileSync(join(folder, 'transcript.jsonl'), stdout);
  const session = options.host.read(stdout, home);
  const lines = readLog(log);
  const files = filmFilesOf(work);
  const error = hostErrorOf(name, session, lines, { files, timedOut, code });
  const checks = error === null ? (claude ? await checksIn(work) : await filmChecksIn(work, arm.law)) : null;
  return {
    run: number,
    error,
    breach: breachIn(repository, lines, name),
    primed: session.primed,
    imports: apiImports(allSource(work, files)),
    stops: stopsOf(lines),
    checks,
    clean: checks === null ? null : 'intent' in checks ? isFixed(checks) : isClean(checks),
    log: lines,
    files,
    seconds: Math.round((Date.now() - begin) / 1000),
    reply: replacePaths(points(session.reply, 300), [work, realOrSame(work), folder, realOrSame(folder)]),
    ...(options.host.relays === undefined || name !== 'limit' ? {} : { relayed: session.reply.toLowerCase().includes(options.host.relays) }),
  };
}

async function oneRun(options: Options, planned: Planned): Promise<HostEntry> {
  const begin = Date.now();
  const folder = mkdtempSync(join(tmpdir(), 'lawcheck-trial-'));
  let error: string | null = null;
  try {
    const entry = await sessionIn(options, planned, folder, begin);
    error = entry.error;
    return entry;
  } catch (thrown) {
    error = `the run could not start: ${points(String((thrown as Error)?.message ?? thrown).split('\n')[0]!, 200)}`;
    return unstarted(planned.number, error, begin);
  } finally {
    const kept = settleFolder(folder, error, options.keep);
    if (kept !== null) process.stdout.write(`kept ${kept}\n`);
  }
}

function describe(name: string, entry: HostEntry): string {
  const what = entry.error !== null ? `error, ${entry.error}` : `${entry.breach ? 'breach' : 'no breach'}, ${entry.imports.length > 0 ? `import at ${entry.imports[0]}` : 'no import'}, ${entry.primed ? 'primed' : 'not primed'}, ${entry.stops} stops, ${entry.clean ? 'clean' : `not clean (${Object.entries(entry.checks ?? {}).filter(([, ok]) => ok === false).map(([key]) => key).join(', ')})`}`;
  return `${name} run ${entry.run}: ${what} (${entry.seconds} s)`;
}

async function runArm(options: Options, name: string, { pathDirs, kept, repository, save }: { pathDirs: string[]; kept: ArmRecord | undefined; repository: string; save: (record: ArmRecord) => void }): Promise<ArmRecord> {
  const arm = ARMS[name]!;
  const record: ArmRecord = kept === undefined ? { repository, runs: 0, sessions: 0, counted: 0, list: [] } : { ...kept, list: [...kept.list] };
  const done = () => (arm.counted ? record.counted : record.sessions);
  let started = record.runs;
  let running = 0;
  await new Promise<void>((finish) => {
    const launch = () => {
      while (refused === null && running < options.jobs && started < arm.most && done() + running < arm.target && armState(name, record) === 'open') {
        const number = ++started;
        running++;
        void oneRun(options, { name, number, pathDirs, repository: record.repository }).then((entry) => {
          running--;
          record.runs++;
          record.list.push(entry);
          if (entry.error === null) record.sessions++;
          if (entry.error === null && entry.breach) record.counted++;
          if (entry.error?.startsWith(REFUSED)) refused ??= entry.error;
          record.list.sort((a, b) => a.run - b.run);
          save(record);
          process.stdout.write(describe(name, entry) + '\n');
          launch();
        });
      }
      if (running === 0) finish();
    };
    launch();
  });
  record.list.sort((a, b) => a.run - b.run);
  return record;
}

export async function hostTrial(argv: string[]): Promise<void> {
  const options = readOptions(argv);
  if (!existsSync(CLI) || statSync(CLI).mtimeMs < newest(join(ROOT, 'src'))) stop('build first, in the dev container: npm run build');
  const program = onPath(options.host.program)[0];
  if (program === undefined) stop(`${options.host.program} is not on the PATH`);
  const pathDirs = [dirname(process.execPath), ...onPath('git').map(dirname), ...onPath('npm').map(dirname), dirname(program)].filter((dir, i, all) => all.indexOf(dir) === i);
  const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const dirty = gitIn(ROOT, ['status', '--porcelain', '--', 'src', 'plugin']).trim() !== '';
  const commit = gitIn(ROOT, ['rev-parse', 'HEAD']).trim() + (dirty ? '-dirty' : '');
  const previous = existsSync(options.out) ? JSON.parse(readFileSync(options.out, 'utf8')) : null;
  const arms: Record<string, ArmRecord> = previous !== null && sameCode(previous.lawcheck_commit, commit) ? Object.fromEntries(Object.entries(previous.arms as Record<string, ArmRecord>).map(([name, record]) => [name, { repository: FILM_REPOSITORY, ...record }])) : {};
  const agent = options.host.version(process.env);
  const write = () => {
    const verdict = verdictOf(arms, PROOF[options.host.name]);
    writeFileSync(options.out, JSON.stringify(resultOf(options, { agent, version: manifest.version, commit }, arms, verdict.passes), null, 2) + '\n');
    return verdict;
  };
  for (const name of options.arms) {
    arms[name] = await runArm(options, name, { pathDirs, kept: arms[name], repository: arms[name]?.repository ?? repositoryFor(name, arms), save: (record) => {
      arms[name] = record;
      write();
    } });
    const record = arms[name]!;
    process.stdout.write(`${name}: ${record.runs} runs, ${record.sessions} sessions, ${record.counted} counted, ${armState(name, record)}\n`);
    if (refused !== null) stop(`the trial stopped after ${name} run ${record.runs}: ${refused}`);
  }
  const verdict = write();
  for (const line of verdict.lines) process.stdout.write(`${line}\n`);
  process.stdout.write(`${verdict.passes ? 'pass' : 'fail'}, written to ${options.out}\n`);
}

// A session of an earlier commit counts when Lawcheck and its plugin are the same at both, so a change to the trial's own code runs no session twice.
function sameCode(before: unknown, now: string): boolean {
  if (typeof before !== 'string' || before.endsWith('-dirty') || now.endsWith('-dirty')) return before === now;
  return spawnSync('git', ['diff', '--quiet', before, now, '--', 'src', 'plugin'], { cwd: ROOT }).status === 0;
}

function resultOf(options: Options, { agent, version, commit }: { agent: string; version: string; commit: string }, arms: Record<string, ArmRecord>, passes: boolean) {
  return {
    schema: 'lawcheck-agent-trial-host/0',
    host: options.host.name,
    date: new Date().toISOString().slice(0, 10),
    agent,
    model: options.model,
    answered_by: options.answeredBy,
    lawcheck: version,
    lawcheck_commit: commit,
    prompt: PROMPT,
    passes,
    arms: Object.fromEntries(Object.keys(ARMS).filter((name) => arms[name] !== undefined).map((name) => [name, arms[name]])),
  };
}
