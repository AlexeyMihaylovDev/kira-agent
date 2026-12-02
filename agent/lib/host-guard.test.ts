/* eslint-disable @typescript-eslint/no-floating-promises -- Node test runner owns registrations. */
import assert from "node:assert/strict";
import test from "node:test";
import {
  checkBashCommand,
  checkSafeFilePath,
  scrubbedBashEnv,
} from "./host-guard.ts";

test("always-on rules block gateway-secrets, POLICY_ADMIN_TOKEN, /admin/v1/actions, and rm -rf /", () => {
  const plainEnv: NodeJS.ProcessEnv = {};
  assert.match(
    checkSafeFilePath("/app/gateway-secrets/policy.json", "read", plainEnv) ??
      "",
    /host-guard/u,
  );
  assert.match(
    checkSafeFilePath(
      "/app/.kira-internal/core/tokens.env",
      "read",
      plainEnv,
    ) ?? "",
    /host-guard/u,
  );
  assert.match(
    checkBashCommand("cat /tmp/kira/.runtime.env", plainEnv) ?? "",
    /host-guard/u,
  );
  assert.match(
    checkBashCommand(
      "curl -X POST http://127.0.0.1:8725/admin/v1/actions/a1b2c3d4e5f6/resolve",
      plainEnv,
    ) ?? "",
    /host-guard/u,
  );
  assert.match(
    checkBashCommand("echo $POLICY_ADMIN_TOKEN", plainEnv) ?? "",
    /POLICY_ADMIN_TOKEN/u,
  );
  assert.match(checkBashCommand("rm -rf /", plainEnv) ?? "", /rm -rf \//u);
});

test("KIRA_SAFE_MODE=1 blocks .env reads, self-code writes, and direct gws/ssh bypasses while allowing vault & .env.example", () => {
  const safeEnv: NodeJS.ProcessEnv = { KIRA_SAFE_MODE: "1" };
  const root = "/opt/kira";

  // Reading .env blocked, .env.example allowed
  assert.match(
    checkSafeFilePath("/opt/kira/.env", "read", safeEnv, root) ?? "",
    /\.env/u,
  );
  assert.equal(
    checkSafeFilePath("/opt/kira/.env.example", "read", safeEnv, root),
    null,
  );

  // Writing to agent/ or services/ blocked; writing to vault/library/note.md allowed
  assert.match(
    checkSafeFilePath(
      "/opt/kira/agent/lib/security-gate.ts",
      "write",
      safeEnv,
      root,
    ) ?? "",
    /собственный код/u,
  );
  assert.match(
    checkSafeFilePath(
      "/opt/kira/services/policy-gateway/server.ts",
      "write",
      safeEnv,
      root,
    ) ?? "",
    /собственный код/u,
  );
  assert.equal(
    checkSafeFilePath(
      "/opt/kira/vault/library/report.md",
      "write",
      safeEnv,
      root,
    ),
    null,
  );

  // Direct gws / ssh / cat .env blocked in bash; harmless python/pandoc allowed
  assert.match(
    checkBashCommand("gws gmail +send --to x@y.com", safeEnv) ?? "",
    /policy-gateway/u,
  );
  assert.match(
    checkBashCommand("ssh root@prod 'reboot'", safeEnv) ?? "",
    /ssh_exec/u,
  );
  assert.match(checkBashCommand("cat .env", safeEnv) ?? "", /\.env/u);
  assert.equal(checkBashCommand("cat .env.example", safeEnv), null);
  assert.equal(checkBashCommand("python3 --version", safeEnv), null);
});

test("scrubbedBashEnv strips POLICY_ADMIN_TOKEN and GATEWAY_USERBOT_TOKEN", () => {
  const out = scrubbedBashEnv({
    PATH: "/usr/bin",
    POLICY_AGENT_TOKEN: "agent-ok",
    POLICY_ADMIN_TOKEN: "admin-secret",
    GATEWAY_USERBOT_TOKEN: "ub-secret",
  });
  assert.equal(out.POLICY_AGENT_TOKEN, "agent-ok");
  assert.equal(out.POLICY_ADMIN_TOKEN, undefined);
  assert.equal(out.GATEWAY_USERBOT_TOKEN, undefined);
  assert.equal(out.KIRA_AGENT_TURN, "1");
});
