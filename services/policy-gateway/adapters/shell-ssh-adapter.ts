import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const EXEC_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_CHARS = 24_000;

export interface ShellSshOptions {
  readonly secretsDir: string;
}

function capOutput(text: string): string {
  return text.length <= MAX_OUTPUT_CHARS
    ? text
    : `${text.slice(0, MAX_OUTPUT_CHARS)}\n…(truncated)`;
}

function cleanExecEnv(): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    LANG: process.env.LANG ?? "en_US.UTF-8",
    TZ: process.env.TZ ?? "UTC",
    HOME: process.env.HOME,
  };
}

export async function executeShellOrSshTool(
  toolName: string,
  args: Readonly<Record<string, unknown>>,
  opts: ShellSshOptions,
): Promise<unknown> {
  if (toolName === "shell_exec") {
    const command = (
      typeof args.command === "string" ? args.command : ""
    ).trim();
    const { stdout, stderr } = await execFileAsync("/bin/sh", ["-c", command], {
      env: cleanExecEnv(),
      timeout: EXEC_TIMEOUT_MS,
      maxBuffer: 2 * 1024 * 1024,
    });
    return {
      ok: true,
      stdout: capOutput(stdout),
      stderr: capOutput(stderr),
    };
  }

  if (toolName === "ssh_exec") {
    const host = (typeof args.host === "string" ? args.host : "").trim();
    const command = (
      typeof args.command === "string" ? args.command : ""
    ).trim();
    if (
      host.startsWith("-") ||
      !/^[A-Za-z0-9._-]+(?:@[A-Za-z0-9._-]+)?$/u.test(host)
    ) {
      throw new Error(
        "Invalid SSH host: option or character injection rejected.",
      );
    }
    const sshKey = join(opts.secretsDir, "ssh", "id_ed25519");
    const knownHosts = join(opts.secretsDir, "ssh", "known_hosts");
    const sshArgs: string[] = [
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=10",
      ...(existsSync(sshKey) ? ["-i", sshKey] : []),
      ...(existsSync(knownHosts)
        ? ["-o", `UserKnownHostsFile=${knownHosts}`]
        : ["-o", "StrictHostKeyChecking=accept-new"]),
      "--",
      host,
      command,
    ];
    const { stdout, stderr } = await execFileAsync("ssh", sshArgs, {
      env: cleanExecEnv(),
      timeout: EXEC_TIMEOUT_MS,
      maxBuffer: 2 * 1024 * 1024,
    });
    return {
      ok: true,
      host,
      stdout: capOutput(stdout),
      stderr: capOutput(stderr),
    };
  }

  throw new Error(`Unsupported shell/ssh tool: ${toolName}`);
}
