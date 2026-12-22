// docs/plugin.md: the timeout in hooks.json less 5 seconds. Only a test changes this value, from an entry of its own that sets it before it imports lawcheck-hook.mjs; no setting, variable or file a user controls reaches this object.
export const DEADLINE = { seconds: 25 };

export class Deadline {
  constructor(seconds) {
    this.seconds = seconds;
    this.at = Date.now() + seconds * 1000;
  }

  left() {
    return Math.max(0, this.at - Date.now());
  }
}
