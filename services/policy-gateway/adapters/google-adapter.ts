import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { GmailMessageMeta } from "../policy-engine.ts";

const execFileAsync = promisify(execFile);
const GWS_TIMEOUT_MS = 45_000;
const GWS_MAX_BUFFER = 4 * 1024 * 1024;

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export interface GoogleAdapterOptions {
  readonly secretsDir: string;
  readonly gwsBinary?: string;
}

function gwsEnv(secretsDir: string): NodeJS.ProcessEnv {
  const gwsHome = join(secretsDir, "gws-home");
  const configDir = join(secretsDir, "gws-config");
  return {
    PATH: process.env.PATH,
    LANG: process.env.LANG ?? "en_US.UTF-8",
    TZ: process.env.TZ ?? "UTC",
    HOME: existsSync(gwsHome) ? gwsHome : process.env.HOME,
    ...(existsSync(configDir)
      ? { GOOGLE_WORKSPACE_CLI_CONFIG_DIR: configDir }
      : {}),
  };
}

async function runGws(
  args: readonly string[],
  opts: GoogleAdapterOptions,
): Promise<unknown> {
  const bin = opts.gwsBinary ?? process.env.GWS_BINARY ?? "gws";
  try {
    const { stdout } = await execFileAsync(bin, [...args], {
      env: gwsEnv(opts.secretsDir),
      timeout: GWS_TIMEOUT_MS,
      maxBuffer: GWS_MAX_BUFFER,
    });
    const trimmed = stdout.trim();
    if (!trimmed) return { ok: true };
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return { output: trimmed };
    }
  } catch (err) {
    const e = err as Error & {
      stderr?: string;
      stdout?: string;
      code?: unknown;
    };
    const detail = (e.stderr || e.stdout || e.message || String(err)).trim();
    throw new Error(
      `gws ${args.slice(0, 2).join(" ")} failed: ${detail.slice(0, 500)}`,
      { cause: err },
    );
  }
}

function extractHeader(
  headers: ReadonlyArray<{ name?: string; value?: string }> | undefined,
  target: string,
): string {
  const lower = target.toLowerCase();
  const found = headers?.find((h) => h.name?.toLowerCase() === lower);
  return found?.value ?? "";
}

export async function fetchGmailMessagesMeta(
  messageIds: readonly string[],
  opts: GoogleAdapterOptions,
): Promise<GmailMessageMeta[]> {
  const results: GmailMessageMeta[] = [];
  for (const id of messageIds) {
    const raw = (await runGws(
      [
        "gmail",
        "users",
        "messages",
        "get",
        "--params",
        JSON.stringify({
          userId: "me",
          id,
          format: "metadata",
          metadataHeaders: ["From", "Subject"],
        }),
      ],
      opts,
    )) as {
      id?: string;
      labelIds?: string[];
      payload?: { headers?: Array<{ name?: string; value?: string }> };
    };
    results.push({
      id: raw.id ?? id,
      from: extractHeader(raw.payload?.headers, "From") || "(unknown)",
      subject: extractHeader(raw.payload?.headers, "Subject") || "(no subject)",
      labelIds: Array.isArray(raw.labelIds) ? raw.labelIds : [],
    });
  }
  return results;
}

export async function executeGoogleTool(
  toolName: string,
  args: Readonly<Record<string, unknown>>,
  opts: GoogleAdapterOptions,
): Promise<unknown> {
  switch (toolName) {
    case "gmail_list": {
      const q = typeof args.query === "string" ? args.query : "";
      const maxResults =
        typeof args.maxResults === "number"
          ? Math.min(50, Math.max(1, args.maxResults))
          : 15;
      return runGws(
        [
          "gmail",
          "users",
          "messages",
          "list",
          "--params",
          JSON.stringify({
            userId: "me",
            maxResults,
            ...(q ? { q } : {}),
          }),
        ],
        opts,
      );
    }

    case "gmail_get": {
      const id = str(args.messageId);
      return runGws(
        [
          "gmail",
          "users",
          "messages",
          "get",
          "--params",
          JSON.stringify({ userId: "me", id, format: "full" }),
        ],
        opts,
      );
    }

    case "gmail_create_draft": {
      const to = str(args.to);
      const subject = str(args.subject);
      const body = str(args.body);
      const mime = [
        `To: ${to}`,
        `Subject: ${subject}`,
        "Content-Type: text/plain; charset=UTF-8",
        "",
        body,
      ].join("\r\n");
      const raw = Buffer.from(mime, "utf8").toString("base64url");
      return runGws(
        [
          "gmail",
          "users",
          "drafts",
          "create",
          "--params",
          JSON.stringify({ userId: "me" }),
          "--json",
          JSON.stringify({ message: { raw } }),
        ],
        opts,
      );
    }

    case "gmail_trash": {
      const ids = Array.isArray(args.messageIds)
        ? args.messageIds.filter((x): x is string => typeof x === "string")
        : [];
      const trashed: string[] = [];
      for (const id of ids) {
        await runGws(
          [
            "gmail",
            "users",
            "messages",
            "trash",
            "--params",
            JSON.stringify({ userId: "me", id }),
          ],
          opts,
        );
        trashed.push(id);
      }
      return { ok: true, trashedCount: trashed.length, trashedIds: trashed };
    }

    case "gmail_modify_labels": {
      const ids = Array.isArray(args.messageIds)
        ? args.messageIds.filter((x): x is string => typeof x === "string")
        : [];
      const addLabelIds = Array.isArray(args.addLabelIds)
        ? args.addLabelIds.filter((x): x is string => typeof x === "string")
        : [];
      const removeLabelIds = Array.isArray(args.removeLabelIds)
        ? args.removeLabelIds.filter((x): x is string => typeof x === "string")
        : [];
      for (const id of ids) {
        await runGws(
          [
            "gmail",
            "users",
            "messages",
            "modify",
            "--params",
            JSON.stringify({ userId: "me", id }),
            "--json",
            JSON.stringify({ addLabelIds, removeLabelIds }),
          ],
          opts,
        );
      }
      return { ok: true, modifiedCount: ids.length };
    }

    case "gmail_send": {
      const to = str(args.to);
      const subject = str(args.subject);
      const body = str(args.body);
      return runGws(
        ["gmail", "+send", "--to", to, "--subject", subject, "--body", body],
        opts,
      );
    }

    case "gmail_reply": {
      const messageId = str(args.messageId);
      const body = str(args.body);
      return runGws(
        ["gmail", "+reply", "--message-id", messageId, "--body", body],
        opts,
      );
    }

    case "calendar_list": {
      const maxResults =
        typeof args.maxResults === "number"
          ? Math.min(50, Math.max(1, args.maxResults))
          : 15;
      return runGws(
        [
          "calendar",
          "events",
          "list",
          "--params",
          JSON.stringify({
            calendarId: "primary",
            singleEvents: true,
            orderBy: "startTime",
            timeMin:
              typeof args.timeMin === "string"
                ? args.timeMin
                : new Date().toISOString(),
            maxResults,
          }),
        ],
        opts,
      );
    }

    case "calendar_create_event": {
      const summary = str(args.summary);
      const start = str(args.start);
      const end = str(args.end);
      const attendees = Array.isArray(args.attendees)
        ? args.attendees
            .filter((x): x is string => typeof x === "string")
            .map((email) => ({ email }))
        : undefined;
      return runGws(
        [
          "calendar",
          "events",
          "insert",
          "--params",
          JSON.stringify({ calendarId: "primary" }),
          "--json",
          JSON.stringify({
            summary,
            start: { dateTime: start },
            end: { dateTime: end },
            ...(typeof args.description === "string"
              ? { description: args.description }
              : {}),
            ...(attendees ? { attendees } : {}),
          }),
        ],
        opts,
      );
    }

    case "calendar_delete_event": {
      const eventId = str(args.eventId);
      return runGws(
        [
          "calendar",
          "events",
          "delete",
          "--params",
          JSON.stringify({ calendarId: "primary", eventId }),
        ],
        opts,
      );
    }

    case "drive_list": {
      const q = typeof args.query === "string" ? args.query : "";
      const pageSize =
        typeof args.maxResults === "number"
          ? Math.min(50, Math.max(1, args.maxResults))
          : 15;
      return runGws(
        [
          "drive",
          "files",
          "list",
          "--params",
          JSON.stringify({ pageSize, ...(q ? { q } : {}) }),
        ],
        opts,
      );
    }

    case "drive_get": {
      const fileId = str(args.fileId);
      return runGws(
        ["drive", "files", "get", "--params", JSON.stringify({ fileId })],
        opts,
      );
    }

    case "drive_upload": {
      const filePath = str(args.filePath);
      const name = str(args.name);
      return runGws(
        ["drive", "+upload", filePath, ...(name ? ["--name", name] : [])],
        opts,
      );
    }

    case "drive_share": {
      const fileId = str(args.fileId);
      const email = str(args.email);
      const role = str(args.role, "reader");
      return runGws(
        [
          "drive",
          "permissions",
          "create",
          "--params",
          JSON.stringify({ fileId }),
          "--json",
          JSON.stringify(
            email
              ? { type: "user", role, emailAddress: email }
              : { type: "anyone", role },
          ),
        ],
        opts,
      );
    }

    case "drive_trash": {
      const fileId = str(args.fileId);
      return runGws(
        [
          "drive",
          "files",
          "update",
          "--params",
          JSON.stringify({ fileId }),
          "--json",
          JSON.stringify({ trashed: true }),
        ],
        opts,
      );
    }

    default:
      throw new Error(`Unsupported Google tool: ${toolName}`);
  }
}
