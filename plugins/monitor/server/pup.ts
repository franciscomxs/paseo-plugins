/// <reference types="node" />
import { spawnProcess, terminateProcess } from "@getpaseo/plugin/server";

/** Runs one pup command and returns its parsed JSON body. */
export type Pup = (args: string[]) => Promise<unknown>;

/** Runs a command to completion and returns its stdout; rejects on a non-zero exit or a timeout. */
export type Exec = (command: string, args: string[]) => Promise<{ stdout: string }>;

const TIMEOUT_MS = 30_000;

/** After a call times out, calls fail at once for this long instead of each waiting the full timeout. */
const COOL_DOWN_MS = 60_000;

const MAX_OUTPUT = 32 * 1024 * 1024;

/**
 * Runs a command and kills its whole process group on timeout: the npm build of pup is a Node
 * wrapper around a native binary, and killing only the wrapper leaves the binary hanging.
 */
export const exec = (command: string, args: string[], timeoutMs = TIMEOUT_MS): Promise<{ stdout: string }> =>
  new Promise((resolve, reject) => {
    const posix = process.platform !== "win32";
    const child = spawnProcess(command, args, { stdio: "pipe", detached: posix });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk;
      if (stdout.length > MAX_OUTPUT) kill();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    let killed = false;
    function kill() {
      killed = true;
      try {
        if (posix && child.pid) process.kill(-child.pid, "SIGKILL");
        else void terminateProcess(child);
      } catch {
        // Already gone.
      }
    }
    const timer = setTimeout(kill, timeoutMs);
    child.on("error", (error: Error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code: number | null) => {
      clearTimeout(timer);
      if (code === 0 && !killed) resolve({ stdout });
      else reject(Object.assign(new Error(`pup exited with ${killed ? "timeout" : `code ${code}`}`), { stderr, killed }));
    });
  });

/**
 * The pup CLI with the user's login; `org` picks a named session.
 *
 * Calls run one at a time: when the OAuth token expires, parallel pup processes would each refresh
 * it, and a refresh token used twice can log the session out.
 */
export function createPup(org: string, run: Exec = exec, coolDownMs = COOL_DOWN_MS): Pup {
  // ponytail: one queue per runner; settings changes create a new runner, which is fine for a few calls per period.
  let queue: Promise<unknown> = Promise.resolve();
  let downUntil = 0;
  let downReason = "";
  return (args) => {
    const call = queue.catch(() => undefined).then(async () => {
      if (Date.now() < downUntil) throw new Error(downReason);
      try {
        const { stdout } = await run("pup", [...(org ? ["--org", org] : []), ...args, "--no-envelope"]);
        return JSON.parse(stdout) as unknown;
      } catch (error) {
        const reason = explain(error);
        if ((error as { killed?: boolean }).killed) {
          downUntil = Date.now() + coolDownMs;
          downReason = reason;
        }
        throw new Error(reason);
      }
    });
    queue = call;
    return call;
  };
}

/** A short reason the user can act on. */
export function explain(error: unknown): string {
  const details = error as { message?: string; stderr?: string; killed?: boolean; signal?: string | null };
  const raw = `${details.message ?? String(error)} ${details.stderr ?? ""}`;
  if (/ENOENT/.test(raw)) return "pup not found on the daemon's PATH";
  if (details.killed || details.signal === "SIGTERM")
    return `pup did not answer in ${TIMEOUT_MS / 1000} s; the system keyring holding its login may be locked`;
  if (/not authenticated|no token|401|pup auth login/i.test(raw)) return "pup is not logged in; run pup auth login, or set the pup session in the plugin settings";
  if (/403|forbidden/i.test(raw)) return "the pup login lacks permission for this data";
  if (/429|rate limit/i.test(raw)) return "Datadog rate limit; trying again later";
  if (error instanceof SyntaxError) return "pup answered something that is not JSON";
  const line = (details.stderr ?? "").split("\n").find((text) => /error/i.test(text)) ?? details.message ?? raw;
  return line.trim().slice(0, 200);
}

/** The session to use: the one set in the settings, else pup's only named session, else pup's default. */
export async function resolveOrg(org: string, run: Exec = exec): Promise<string> {
  if (org) return org;
  try {
    const sessions = (await createPup("", run)(["auth", "list"])) as { org?: string }[];
    return Array.isArray(sessions) && sessions.length === 1 ? (sessions[0]?.org ?? "") : "";
  } catch {
    return "";
  }
}
