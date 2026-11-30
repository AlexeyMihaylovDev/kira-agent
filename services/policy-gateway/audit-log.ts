import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  isSecretValue,
  redactSecretValues,
  secretValuesFromEnv,
} from "../../packages/secret-redaction/index.ts";

export interface AuditEntry {
  readonly ts: string;
  readonly tool: string;
  readonly outcome:
    | "allowed"
    | "allowed_with_notice"
    | "queued_for_approval"
    | "approved_by_owner"
    | "denied_by_owner"
    | "denied_by_policy"
    | "execution_failed";
  readonly actionId?: string;
  readonly actor?: string;
  readonly detail?: string;
  readonly argsPreview?: string;
}

export class PolicyAuditLogger {
  private readonly logPath: string;

  constructor(logPath: string) {
    this.logPath = logPath;
  }

  record(entry: Omit<AuditEntry, "ts">): void {
    try {
      mkdirSync(dirname(this.logPath), { recursive: true, mode: 0o700 });
      const envStrings: Record<string, string> = {};
      for (const [k, v] of Object.entries(process.env)) {
        if (typeof v === "string") envStrings[k] = v;
      }
      const secrets = secretValuesFromEnv(envStrings).filter(isSecretValue);
      const clean: AuditEntry = {
        ts: new Date().toISOString(),
        tool: entry.tool,
        outcome: entry.outcome,
        ...(entry.actionId ? { actionId: entry.actionId } : {}),
        ...(entry.actor ? { actor: entry.actor } : {}),
        ...(entry.detail
          ? { detail: redactSecretValues(entry.detail, secrets).slice(0, 400) }
          : {}),
        ...(entry.argsPreview
          ? {
              argsPreview: redactSecretValues(entry.argsPreview, secrets).slice(
                0,
                500,
              ),
            }
          : {}),
      };
      appendFileSync(this.logPath, `${JSON.stringify(clean)}\n`, {
        mode: 0o600,
      });
    } catch (err) {
      console.error("[policy-gateway] failed to write audit log:", err);
    }
  }

  tail(limit = 30): AuditEntry[] {
    if (!existsSync(this.logPath)) return [];
    try {
      const lines = readFileSync(this.logPath, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean);
      return lines.slice(-limit).map((line) => JSON.parse(line) as AuditEntry);
    } catch {
      return [];
    }
  }
}
