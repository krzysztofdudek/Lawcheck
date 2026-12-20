// A read waits for a grammar between the step that names its file and the parse, and a second read let in then writes its own step, so the memory guard would name the wrong file and the wrong rule; the reads of a run take turns.
export class Turns {
  private last: Promise<unknown> = Promise.resolve();

  take<T>(work: () => Promise<T>): Promise<T> {
    const done = this.last.then(work);
    // A failed read fails only its own caller, through done, and the next turn still runs.
    this.last = done.catch(() => undefined);
    return done;
  }
}
