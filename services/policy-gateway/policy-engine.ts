import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import defaultPolicyJson from "./policy.default.json" with { type: "json" };

export type PolicyMode =
  "allow" | "allow_with_limits" | "require_approval" | "deny";

export interface GmailTrashRule {
  readonly mode: PolicyMode;
  readonly maxPerBurst: number;
  readonly maxPerHour: number;
  readonly forbidLabels: readonly string[];
  readonly protectedSenders: readonly string[];
}

export interface PolicyConfig {
  readonly version: number;
  readonly approvalTtlSeconds: number;
  readonly gmail: {
    readonly trash: GmailTrashRule;
    readonly modifyLabels: {
      readonly mode: PolicyMode;
      readonly maxPerBurst: number;
      readonly maxPerHour: number;
    };
    readonly createDraft: { readonly mode: PolicyMode };
    readonly send: {
      readonly mode: PolicyMode;
      readonly trustedRecipients: readonly string[];
    };
    readonly reply: {
      readonly mode: PolicyMode;
      readonly trustedRecipients: readonly string[];
    };
    readonly deleteForever: { readonly mode: PolicyMode };
  };
  readonly workspace: {
    readonly calendarList: { readonly mode: PolicyMode };
    readonly calendarCreateEvent: {
      readonly mode: PolicyMode;
      readonly maxPerHour: number;
      readonly requireApprovalWithExternalAttendees: boolean;
    };
    readonly calendarDeleteEvent: { readonly mode: PolicyMode };
    readonly driveList: { readonly mode: PolicyMode };
    readonly driveGet: { readonly mode: PolicyMode };
    readonly driveUpload: { readonly mode: PolicyMode };
    readonly driveShare: { readonly mode: PolicyMode };
    readonly driveTrash: { readonly mode: PolicyMode };
  };
  readonly userbot: {
    readonly listDialogs: { readonly mode: PolicyMode };
    readonly getMessages: { readonly mode: PolicyMode };
    readonly searchMessages: { readonly mode: PolicyMode };
    readonly sendMessage: { readonly mode: PolicyMode };
    readonly replyMessage: { readonly mode: PolicyMode };
    readonly forwardMessage: { readonly mode: PolicyMode };
    readonly deleteMessages: { readonly mode: PolicyMode };
  };
  readonly shell: {
    readonly safeReadPrefixes: readonly string[];
    readonly denyPatterns: readonly string[];
    readonly sshDefaultMode: PolicyMode;
  };
}

export type PolicyDecision =
  | { readonly verdict: "allow" }
  | { readonly verdict: "allow_with_notice"; readonly notice: string }
  | {
      readonly verdict: "require_approval";
      readonly title: string;
      readonly fields: ReadonlyArray<readonly [string, string]>;
    }
  | { readonly verdict: "deny"; readonly reason: string };

export interface GmailMessageMeta {
  readonly id: string;
  readonly from: string;
  readonly subject: string;
  readonly labelIds: readonly string[];
}

const HOUR_MS = 60 * 60 * 1000;
const SHELL_META_RE = /[;&|`$<>\\\n\r]/u;
const ALWAYS_DENY_SHELL_RE =
  /gateway-secrets|gateway-data|\.kira-internal|\bPOLICY_ADMIN_TOKEN\b|\bPOLICY_AGENT_TOKEN\b|\bGATEWAY_USERBOT_TOKEN\b|(?:^|[\s"'/])(?:\.env\b|[^\s"'/]+\.(?:env|token|session)\b)/iu;

export function defaultPolicyConfig(): PolicyConfig {
  return defaultPolicyJson as PolicyConfig;
}

export function loadPolicyConfig(policyPath?: string): PolicyConfig {
  if (!policyPath || !existsSync(policyPath)) return defaultPolicyConfig();
  const parsed = JSON.parse(
    readFileSync(policyPath, "utf8"),
  ) as Partial<PolicyConfig>;
  const base = defaultPolicyConfig();
  return {
    ...base,
    ...parsed,
    gmail: { ...base.gmail, ...parsed.gmail },
    workspace: { ...base.workspace, ...parsed.workspace },
    userbot: { ...base.userbot, ...parsed.userbot },
    shell: { ...base.shell, ...parsed.shell },
  };
}

export class SlidingRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly persistPath: string | null;

  constructor(persistPath?: string) {
    this.persistPath = persistPath ?? null;
    if (this.persistPath && existsSync(this.persistPath)) {
      try {
        const raw = JSON.parse(
          readFileSync(this.persistPath, "utf8"),
        ) as Record<string, number[]>;
        for (const [k, timestamps] of Object.entries(raw)) {
          if (Array.isArray(timestamps)) {
            this.buckets.set(
              k,
              timestamps.filter((n) => typeof n === "number"),
            );
          }
        }
      } catch {
        // Ignore corrupted rate-limit snapshot and start fresh.
      }
    }
  }

  checkAndConsume(
    key: string,
    count: number,
    maxPerHour: number,
    now = Date.now(),
  ): { readonly ok: boolean; readonly usedInHour: number } {
    const cutoff = now - HOUR_MS;
    const prev = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (prev.length + count > maxPerHour) {
      this.buckets.set(key, prev);
      return { ok: false, usedInHour: prev.length };
    }
    const next = [...prev, ...Array.from({ length: count }, () => now)];
    this.buckets.set(key, next);
    this.save();
    return { ok: true, usedInHour: next.length };
  }

  private save(): void {
    if (!this.persistPath) return;
    try {
      mkdirSync(dirname(this.persistPath), { recursive: true, mode: 0o700 });
      const obj: Record<string, number[]> = {};
      for (const [k, v] of this.buckets.entries()) obj[k] = v;
      writeFileSync(join(this.persistPath), JSON.stringify(obj), {
        mode: 0o600,
      });
    } catch {
      // Non-fatal persistence error; in-memory window still enforces limit.
    }
  }
}

function clip(value: unknown, max = 280): string {
  const s = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

function normalizeEmail(raw: string): string {
  const match = /<([^>]+)>/u.exec(raw);
  return (match ? match[1] : raw).trim().toLowerCase();
}

function matchesSenderList(
  sender: string,
  patterns: readonly string[],
): boolean {
  const email = normalizeEmail(sender);
  const rawLower = sender.toLowerCase();
  return patterns.some((p) => {
    const pat = p.trim().toLowerCase();
    if (!pat) return false;
    if (pat.startsWith("@")) return email.endsWith(pat);
    return email === pat || rawLower.includes(pat);
  });
}

function modeDecision(
  mode: PolicyMode,
  title: string,
  fields: ReadonlyArray<readonly [string, string]>,
  denyReason: string,
): PolicyDecision {
  if (mode === "allow" || mode === "allow_with_limits")
    return { verdict: "allow" };
  if (mode === "deny") return { verdict: "deny", reason: denyReason };
  return { verdict: "require_approval", title, fields };
}

export class PolicyEngine {
  private readonly config: PolicyConfig;
  private readonly limiter: SlidingRateLimiter;

  constructor(config: PolicyConfig, limiter?: SlidingRateLimiter) {
    this.config = config;
    this.limiter = limiter ?? new SlidingRateLimiter();
  }

  get approvalTtlMs(): number {
    return Math.max(60, this.config.approvalTtlSeconds) * 1000;
  }

  evaluateGmailTrash(
    messages: readonly GmailMessageMeta[],
    now = Date.now(),
  ): PolicyDecision {
    const rule = this.config.gmail.trash;
    if (rule.mode === "deny") {
      return {
        verdict: "deny",
        reason: "Gmail trash запрещён политикой (mode=deny).",
      };
    }
    if (messages.length === 0) {
      return { verdict: "deny", reason: "Список писем пуст." };
    }
    if (rule.mode === "require_approval") {
      return {
        verdict: "require_approval",
        title: `Переместить письма в Корзину (${messages.length} шт.)`,
        fields: messages
          .slice(0, 5)
          .map((m) => [m.id, `${clip(m.from, 60)} — ${clip(m.subject, 80)}`]),
      };
    }

    for (const msg of messages) {
      const forbiddenLabel = msg.labelIds.find((lbl) =>
        rule.forbidLabels.includes(lbl),
      );
      if (forbiddenLabel) {
        return {
          verdict: "deny",
          reason: `Письмо "${clip(msg.subject, 80)}" (${clip(msg.from, 60)}) защищено ярлыком ${forbiddenLabel} — перемещение в Корзину заблокировано кодом шлюза.`,
        };
      }
      if (matchesSenderList(msg.from, rule.protectedSenders)) {
        return {
          verdict: "deny",
          reason: `Отправитель "${clip(msg.from, 60)}" входит в защищённый список protectedSenders — перемещение в Корзину заблокировано.`,
        };
      }
    }

    if (rule.mode === "allow_with_limits") {
      if (messages.length > rule.maxPerBurst) {
        return {
          verdict: "deny",
          reason: `Запрошено перемещение ${messages.length} писем за раз, но лимит maxPerBurst=${rule.maxPerBurst}. Разбейте чистку на небольшие порции или попросите владельца подтвердить.`,
        };
      }
      const rate = this.limiter.checkAndConsume(
        "gmail.trash",
        messages.length,
        rule.maxPerHour,
        now,
      );
      if (!rate.ok) {
        return {
          verdict: "deny",
          reason: `Превышен часовой лимит перемещения писем в Корзину (${rate.usedInHour}/${rule.maxPerHour} в час).`,
        };
      }
    }

    const summaryLines = messages
      .slice(0, 6)
      .map((m) => `• ${clip(m.from, 50)}: ${clip(m.subject, 70)}`)
      .join("\n");
    return {
      verdict: "allow_with_notice",
      notice: `🗑 Policy Gateway: в Корзину Gmail перемещено ${messages.length} пис. (доступны 30 дней для восстановления):\n${summaryLines}`,
    };
  }

  evaluateTool(
    toolName: string,
    args: Readonly<Record<string, unknown>>,
    now = Date.now(),
  ): PolicyDecision {
    switch (toolName) {
      case "gmail_list":
      case "gmail_get":
        return { verdict: "allow" };

      case "gmail_create_draft":
        return modeDecision(
          this.config.gmail.createDraft.mode,
          "Создать черновик в Gmail",
          [
            ["Кому", clip(args.to, 120)],
            ["Тема", clip(args.subject, 120)],
          ],
          "Создание черновиков запрещено.",
        );

      case "gmail_modify_labels": {
        const rule = this.config.gmail.modifyLabels;
        const ids = Array.isArray(args.messageIds) ? args.messageIds : [];
        if (rule.mode === "deny") {
          return { verdict: "deny", reason: "Изменение ярлыков запрещено." };
        }
        if (rule.mode === "allow_with_limits") {
          if (ids.length > rule.maxPerBurst) {
            return {
              verdict: "deny",
              reason: `Превышен лимит maxPerBurst=${rule.maxPerBurst} для изменения ярлыков.`,
            };
          }
          const rate = this.limiter.checkAndConsume(
            "gmail.modifyLabels",
            Math.max(1, ids.length),
            rule.maxPerHour,
            now,
          );
          if (!rate.ok) {
            return {
              verdict: "deny",
              reason: `Превышен часовой лимит изменения ярлыков (${rule.maxPerHour}/ч).`,
            };
          }
        }
        return { verdict: "allow" };
      }

      case "gmail_send":
      case "gmail_reply": {
        const rule =
          toolName === "gmail_send"
            ? this.config.gmail.send
            : this.config.gmail.reply;
        const to = typeof args.to === "string" ? args.to : "";
        if (rule.mode === "deny") {
          return {
            verdict: "deny",
            reason: "Отправка писем запрещена политикой.",
          };
        }
        if (
          to &&
          rule.trustedRecipients.length > 0 &&
          matchesSenderList(to, rule.trustedRecipients)
        ) {
          return { verdict: "allow" };
        }
        return modeDecision(
          rule.mode,
          toolName === "gmail_send"
            ? "Отправить письмо через Gmail"
            : "Ответить на письмо в Gmail",
          [
            ...(to ? ([["Кому", clip(to, 120)]] as const) : []),
            ...(typeof args.messageId === "string"
              ? ([["На письмо ID", clip(args.messageId, 80)]] as const)
              : []),
            ...(typeof args.subject === "string"
              ? ([["Тема", clip(args.subject, 140)]] as const)
              : []),
            ["Текст", clip(args.body, 350)],
          ],
          "Отправка писем запрещена.",
        );
      }

      case "gmail_delete_forever":
        return {
          verdict: "deny",
          reason:
            "Безвозвратное удаление писем (deleteForever) жёстко заблокировано в Policy Gateway. Используйте gmail_trash (Корзина, 30 дней).",
        };

      case "calendar_list":
        return modeDecision(
          this.config.workspace.calendarList.mode,
          "Чтение календаря",
          [],
          "Чтение календаря запрещено.",
        );

      case "calendar_create_event": {
        const rule = this.config.workspace.calendarCreateEvent;
        if (rule.mode === "deny") {
          return { verdict: "deny", reason: "Создание событий запрещено." };
        }
        const attendees = Array.isArray(args.attendees) ? args.attendees : [];
        if (rule.requireApprovalWithExternalAttendees && attendees.length > 0) {
          return {
            verdict: "require_approval",
            title: "Создать встречу с приглашением участников",
            fields: [
              ["Название", clip(args.summary, 140)],
              ["Начало", clip(args.start, 80)],
              ["Участники", clip(attendees.join(", "), 200)],
            ],
          };
        }
        if (rule.mode === "allow_with_limits") {
          const rate = this.limiter.checkAndConsume(
            "calendar.create",
            1,
            rule.maxPerHour,
            now,
          );
          if (!rate.ok) {
            return {
              verdict: "deny",
              reason: `Превышен лимит создания событий (${rule.maxPerHour}/ч).`,
            };
          }
          return { verdict: "allow" };
        }
        return modeDecision(
          rule.mode,
          "Создать событие в календаре",
          [
            ["Название", clip(args.summary, 140)],
            ["Начало", clip(args.start, 80)],
          ],
          "Создание событий запрещено.",
        );
      }

      case "calendar_delete_event":
        return modeDecision(
          this.config.workspace.calendarDeleteEvent.mode,
          "Удалить событие из Google Календаря",
          [["Event ID", clip(args.eventId, 120)]],
          "Удаление событий запрещено.",
        );

      case "drive_list":
      case "drive_get":
        return { verdict: "allow" };

      case "drive_upload":
        return modeDecision(
          this.config.workspace.driveUpload.mode,
          "Загрузить файл в Google Drive",
          [
            ["Имя файла", clip(args.name, 140)],
            ["Источник", clip(args.filePath, 180)],
          ],
          "Загрузка файлов в Drive запрещена.",
        );

      case "drive_share":
        return modeDecision(
          this.config.workspace.driveShare.mode,
          "Открыть доступ к файлу в Google Drive",
          [
            ["File ID", clip(args.fileId, 120)],
            ["Кому", clip(args.email ?? "по ссылке", 120)],
            ["Роль", clip(args.role ?? "reader", 40)],
          ],
          "Шаринг файлов в Drive запрещён.",
        );

      case "drive_trash":
        return modeDecision(
          this.config.workspace.driveTrash.mode,
          "Переместить файл Google Drive в Корзину",
          [["File ID", clip(args.fileId, 120)]],
          "Удаление файлов Drive запрещено.",
        );

      case "userbot_list_dialogs":
      case "userbot_get_messages":
      case "userbot_search":
        return { verdict: "allow" };

      case "userbot_send_message":
      case "userbot_reply":
      case "userbot_forward": {
        const mode =
          toolName === "userbot_send_message"
            ? this.config.userbot.sendMessage.mode
            : toolName === "userbot_reply"
              ? this.config.userbot.replyMessage.mode
              : this.config.userbot.forwardMessage.mode;
        return modeDecision(
          mode,
          "Отправить сообщение от вашего личного аккаунта Telegram",
          [
            ["Чат / получатель", clip(args.chat ?? args.toChat, 120)],
            ["Текст / сообщение", clip(args.text ?? args.messageId, 350)],
          ],
          "Отправка через личный Telegram запрещена политикой.",
        );
      }

      case "userbot_delete_messages":
        return {
          verdict: "deny",
          reason:
            "Удаление переписок и сообщений в личном Telegram жёстко заблокировано в Policy Gateway.",
        };

      case "shell_exec": {
        const cmd = typeof args.command === "string" ? args.command.trim() : "";
        if (!cmd) return { verdict: "deny", reason: "Пустая команда." };
        if (ALWAYS_DENY_SHELL_RE.test(cmd)) {
          return {
            verdict: "deny",
            reason:
              "Команда заблокирована Policy Gateway: чтение секретов и токенов запрещено.",
          };
        }
        for (const pat of this.config.shell.denyPatterns) {
          if (new RegExp(pat, "iu").test(cmd)) {
            return {
              verdict: "deny",
              reason: `Команда заблокирована правилом безопасности (${pat}).`,
            };
          }
        }
        // Only exact safe read-only commands (or `systemctl status <unit>`) bypass approval,
        // preventing argument-reading tricks such as `date -f /secret`.
        if (
          !SHELL_META_RE.test(cmd) &&
          this.config.shell.safeReadPrefixes.some(
            (prefix) =>
              cmd === prefix ||
              (prefix === "systemctl status" &&
                /^systemctl status [A-Za-z0-9_.@-]+$/u.test(cmd)),
          )
        ) {
          return { verdict: "allow" };
        }
        return {
          verdict: "require_approval",
          title: "Выполнить системную команду",
          fields: [["Команда", clip(cmd, 320)]],
        };
      }

      case "ssh_exec": {
        const host = typeof args.host === "string" ? args.host.trim() : "";
        const cmd = typeof args.command === "string" ? args.command.trim() : "";
        if (!host || !cmd) {
          return { verdict: "deny", reason: "Укажите host и command для SSH." };
        }
        for (const pat of this.config.shell.denyPatterns) {
          if (new RegExp(pat, "iu").test(cmd)) {
            return {
              verdict: "deny",
              reason: `SSH-команда заблокирована правилом безопасности (${pat}).`,
            };
          }
        }
        return modeDecision(
          this.config.shell.sshDefaultMode,
          `Выполнить SSH-команду на хосте ${clip(host, 80)}`,
          [
            ["Хост", clip(host, 100)],
            ["Команда", clip(cmd, 320)],
          ],
          "SSH-команды запрещены политикой.",
        );
      }

      default:
        return {
          verdict: "deny",
          reason: `Неизвестный инструмент Policy Gateway: ${toolName}`,
        };
    }
  }
}
