export interface Update {
  /** The new version, or the list of file names when no version is set. */
  version: string;
  /** `load-error` when a script or stylesheet failed to load, otherwise `deploy`. */
  reason: 'deploy' | 'load-error';
  /** Reloads the page now. */
  reload(): void;
}

export interface WatchOptions {
  /** The version this page was built from. Leave out to compare script file names. */
  version?: string;
  /** Where to look. Default: `/version.txt` with `version`, otherwise the current page. */
  url?: string;
  /** Returns the live version. Replaces `url`. */
  getVersion?: () => string | undefined | Promise<string | undefined>;
  /** Milliseconds between checks. Default: 300000 (5 minutes). */
  interval?: number;
  /** Return true to hold back a reload, for example during an upload. */
  isBusy?: () => boolean;
  /** Called once per new version. Turns automatic reloads off. */
  onUpdate?: (update: Update) => void;
}

export interface Watcher {
  /** Checks now. Resolves to true when a newer version is live. */
  check(): Promise<boolean>;
  /** Reloads the page now. */
  reload(): void;
  /** Call this when your code catches a failed `import()`. */
  loadFailed(): Promise<void>;
  /** Tells freshtab that typed text has been saved. */
  saved(): void;
  /** Stops watching. */
  stop(): void;
}

export function watchDeploys(options?: WatchOptions): Watcher;
