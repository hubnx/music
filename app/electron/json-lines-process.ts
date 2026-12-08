/**
 * A child process that speaks JSON lines: requests on its input, events on its output; its standard
 * error is its log, kept in a file for when something goes wrong. The engine and install.py both do.
 */
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createWriteStream, existsSync, renameSync } from "node:fs";
import readline from "node:readline";
import { parseEventLine } from "../src/shared/engine-protocol.ts";
import { logError, errorName } from "./app-log.ts";

export interface ProcessCommand {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  logFile: string;
}

export class JsonLinesProcess<Event extends { event: string }> {
  private child: ChildProcessWithoutNullStreams | null = null;
  private closed: Promise<void> = Promise.resolve();

  constructor(
    private readonly run: ProcessCommand,
    private readonly onEvent: (event: Event) => void,
    private readonly onExit: (code: number | null) => void,
  ) {}

  start(): void {
    // The last run's log stays beside the new one: "Try again" mustn't erase what went wrong.
    if (existsSync(this.run.logFile)) renameSync(this.run.logFile, this.run.logFile.replace(/\.log$/, ".previous.log"));
    const log = createWriteStream(this.run.logFile, { flags: "w" });
    // Its own process group, so ending it ends what it started too (uv run starts Python).
    const child = spawn(this.run.command, this.run.args, {
      cwd: this.run.cwd, env: this.run.env, windowsHide: true, detached: process.platform !== "win32",
    });
    child.stderr.pipe(log);
    readline.createInterface({ input: child.stdout }).on("line", (line) => {
      if (!line.trim()) return;
      try {
        this.onEvent(parseEventLine<Event>(line));
      } catch (error) {
        logError("process_line_unreadable", this.run.command, errorName(error));
      }
    });
    // A command that can't start (a missing Python) ends here too, with no code.
    child.on("error", (error) => logError("process_failed_to_start", this.run.command, error));
    this.closed = new Promise((resolve) => {
      child.on("close", (code) => {
        log.end();
        this.child = null;
        this.onExit(code);
        resolve();
      });
    });
    this.child = child;
  }

  send(message: object): void {
    if (!this.child) throw new Error(`process not running: ${this.run.command}`);
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  get running(): boolean {
    return this.child !== null;
  }

  /** Asks it to finish by closing its input, ends it and what it started if it hasn't within the
   * grace period, and resolves once it has closed. */
  async stop(graceMilliseconds = 5000): Promise<void> {
    if (!this.child) return;
    this.child.stdin.end();
    const timer = setTimeout(() => this.kill(), graceMilliseconds);
    await this.closed;
    clearTimeout(timer);
  }

  /** Ends it and everything it started, at once: for quitting. */
  kill(): void {
    const pid = this.child?.pid;
    if (pid === undefined) return;
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
    } else {
      try {
        process.kill(-pid, "SIGKILL"); // the whole group
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; // ESRCH: already gone
      }
    }
  }
}
