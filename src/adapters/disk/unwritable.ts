export class Unwritable extends Error {
  constructor(
    readonly path: string,
    readonly cause: string,
    readonly next: string | null = null,
  ) {
    super(`${path} cannot be written (${cause})`);
  }
}
