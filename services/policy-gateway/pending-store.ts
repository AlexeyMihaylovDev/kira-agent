import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

export type PendingStatus =
  "pending" | "approved" | "denied" | "expired" | "executed" | "failed";

export interface PendingActionRecord {
  readonly id: string;
  readonly toolName: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly payloadSha256: string;
  readonly title: string;
  readonly fields: ReadonlyArray<readonly [string, string]>;
  readonly fullText?: { readonly label: string; readonly text: string };
  readonly createdAt: number;
  readonly expiresAt: number;
  status: PendingStatus;
  resolvedBy?: string;
  resolvedAt?: number;
  telegramChatId?: string;
  telegramMessageId?: number;
  resultSummary?: string;
  error?: string;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([a], [b]) => a.localeCompare(b),
  );
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
    .join(",")}}`;
}

export function computePayloadSha256(
  toolName: string,
  args: Readonly<Record<string, unknown>>,
): string {
  return createHash("sha256")
    .update(`${toolName}:${canonicalJson(args)}`)
    .digest("hex");
}

export class PendingActionStore {
  private readonly filePath: string;
  private readonly records = new Map<string, PendingActionRecord>();

  constructor(filePath: string) {
    this.filePath = filePath;
    this.load();
  }

  create(params: {
    readonly toolName: string;
    readonly args: Readonly<Record<string, unknown>>;
    readonly title: string;
    readonly fields: ReadonlyArray<readonly [string, string]>;
    readonly fullText?: { readonly label: string; readonly text: string };
    readonly ttlMs: number;
    readonly now?: number;
  }): PendingActionRecord {
    const now = params.now ?? Date.now();
    const id = randomBytes(6).toString("hex");
    const clonedArgs = JSON.parse(JSON.stringify(params.args)) as Record<
      string,
      unknown
    >;
    const record: PendingActionRecord = {
      id,
      toolName: params.toolName,
      args: clonedArgs,
      payloadSha256: computePayloadSha256(params.toolName, clonedArgs),
      title: params.title,
      fields: params.fields,
      ...(params.fullText ? { fullText: params.fullText } : {}),
      createdAt: now,
      expiresAt: now + params.ttlMs,
      status: "pending",
    };
    this.records.set(id, record);
    this.pruneOld(now);
    this.save();
    return record;
  }

  attachTelegramMessage(id: string, chatId: string, messageId: number): void {
    const rec = this.records.get(id);
    if (!rec) return;
    rec.telegramChatId = chatId;
    rec.telegramMessageId = messageId;
    this.save();
  }

  get(id: string, now = Date.now()): PendingActionRecord | undefined {
    const rec = this.records.get(id);
    if (!rec) return undefined;
    if (rec.status === "pending" && now > rec.expiresAt) {
      rec.status = "expired";
      this.save();
    }
    return rec;
  }

  claimDecision(
    id: string,
    decision: "approve" | "deny",
    resolvedBy: string,
    now = Date.now(),
  ):
    | { readonly ok: true; readonly record: PendingActionRecord }
    | {
        readonly ok: false;
        readonly reason:
          "not_found" | "expired" | "already_resolved" | "tampered";
        readonly status?: PendingStatus;
      } {
    const rec = this.get(id, now);
    if (!rec) return { ok: false, reason: "not_found" };
    if (rec.status === "expired")
      return { ok: false, reason: "expired", status: "expired" };
    if (rec.status !== "pending") {
      return { ok: false, reason: "already_resolved", status: rec.status };
    }
    const actualHash = computePayloadSha256(rec.toolName, rec.args);
    if (actualHash !== rec.payloadSha256) {
      rec.status = "failed";
      rec.error = "Payload integrity check failed";
      this.save();
      return { ok: false, reason: "tampered", status: "failed" };
    }
    rec.status = decision === "approve" ? "approved" : "denied";
    rec.resolvedBy = resolvedBy;
    rec.resolvedAt = now;
    this.save();
    return { ok: true, record: rec };
  }

  markExecuted(id: string, resultSummary: string): void {
    const rec = this.records.get(id);
    if (!rec) return;
    rec.status = "executed";
    rec.resultSummary = resultSummary;
    this.save();
  }

  markFailed(id: string, error: string): void {
    const rec = this.records.get(id);
    if (!rec) return;
    rec.status = "failed";
    rec.error = error;
    this.save();
  }

  private pruneOld(now: number): void {
    const cutoff = now - 24 * 60 * 60 * 1000;
    for (const [id, rec] of this.records.entries()) {
      if (rec.createdAt < cutoff && rec.status !== "pending") {
        this.records.delete(id);
      }
    }
  }

  private load(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const parsed = JSON.parse(
        readFileSync(this.filePath, "utf8"),
      ) as PendingActionRecord[];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item.id === "string") {
            this.records.set(item.id, item);
          }
        }
      }
    } catch {
      // Start empty if corrupted.
    }
  }

  private save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true, mode: 0o700 });
    const tmp = join(
      dirname(this.filePath),
      `.pending-${process.pid}-${randomBytes(4).toString("hex")}.tmp`,
    );
    const list = [...this.records.values()];
    writeFileSync(tmp, `${JSON.stringify(list, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, this.filePath);
  }
}
