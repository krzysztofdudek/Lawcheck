export interface OwnFilesDoor {
  docText(file: string): string | null;
  // The version of the Lawcheck that runs.
  version(): string;
}
