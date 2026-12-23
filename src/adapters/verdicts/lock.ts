import { thenAgain } from '../../core/report/next-steps.js';
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOCAL } from '../../core/report/paths.js';
import { Unwritable } from '../../core/doors/disk.js';
import { writing } from './errors.js';
import { hasEnded, textOrNull } from './local-folder.js';

const LOCK_WAIT_MS = 10_000;
const NAME = 'verdicts.lock';
const SHOWN = `${LOCAL}/${NAME}`;

// A run holds the lock for one write, so a lock older than the wait is stale even when its pid now names another live process.
function isStale(lock: string): boolean {
  try {
    if (Date.now() - statSync(lock).mtimeMs > LOCK_WAIT_MS) return true;
  } catch {
    // The lock is gone already, so there is no stale lock to break.
    return false;
  }
  try {
    const owner = Number(textOrNull(join(lock, 'pid')));
    if (Number.isInteger(owner) && owner > 0) return hasEnded(owner);
  } catch {
    // The owner has made the folder and not yet written its pid, or has just removed it.
  }
  return false;
}

function isListed(folder: string, name: string): boolean {
  try {
    return readdirSync(folder).includes(name);
  } catch {
    // A folder that cannot be listed holds no lock this run can see.
    return false;
  }
}

type Refusal = 'held' | 'deleting' | 'denied';

// Windows refuses with EPERM both a folder whose delete another run has begun and not ended, which keeps its name listed until then and is waited out as a held lock is, and a folder the rights of .lawcheck/.local deny, whose name is not listed.
function tryToTake(local: string): Refusal | null {
  try {
    mkdirSync(join(local, NAME));
    return null;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EPERM' && process.platform === 'win32') return isListed(local, NAME) ? 'deleting' : 'denied';
    if (code === 'EEXIST') return 'held';
    throw new Unwritable(SHOWN, code ?? 'the system gave no error code');
  }
}

function waitedOut(refusal: Refusal): Unwritable {
  if (refusal === 'deleting') {
    const next = `a program still holds ${SHOWN} open, such as another Lawcheck run or a virus scanner: run lawcheck check again once it is closed`;
    return new Unwritable(SHOWN, 'EPERM', next);
  }
  const next = thenAgain('let the other Lawcheck run in this repository end, or end it', 'check');
  return new Unwritable(SHOWN, 'EBUSY, held by another Lawcheck run through the 10 seconds this run waited', next);
}

function takeLock(local: string): void {
  const lock = join(local, NAME);
  const deadline = Date.now() + LOCK_WAIT_MS;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  let denied = false;
  for (let refusal = tryToTake(local); refusal !== null; refusal = tryToTake(local)) {
    if (refusal === 'denied') {
      // With no name listed the delete may have just ended, so the folder is tried once more before the run stops.
      if (denied) throw new Unwritable(SHOWN, 'EPERM', thenAgain(`let Lawcheck make folders in ${LOCAL}`, 'check'));
      denied = true;
      continue;
    }
    denied = false;
    if (refusal === 'held' && isStale(lock)) {
      rmSync(lock, { recursive: true, force: true });
      continue;
    }
    if (Date.now() > deadline) throw waitedOut(refusal);
    Atomics.wait(pause, 0, 0, 5);
  }
}

// Two runs at once each read the verdicts file, add their lines and replace it, so the replacing is done under a lock that a killed run leaves stale.
export function locked<T>(local: string, work: () => T): T {
  takeLock(local);
  const lock = join(local, NAME);
  try {
    writing(SHOWN, () => writeFileSync(join(lock, 'pid'), String(process.pid)));
    return work();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}
