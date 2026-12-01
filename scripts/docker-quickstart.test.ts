/* eslint-disable @typescript-eslint/no-floating-promises -- Node test runner owns registrations. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

test(".env.example defines Policy Gateway tokens and satisfies every required variable in docker-compose.yml", () => {
  const envExample = parseEnv(read(".env.example"));
  assert.ok(
    "POLICY_AGENT_TOKEN" in envExample,
    ".env.example must declare POLICY_AGENT_TOKEN",
  );
  assert.ok(
    "POLICY_ADMIN_TOKEN" in envExample,
    ".env.example must declare POLICY_ADMIN_TOKEN",
  );

  const compose = read("docker-compose.yml");
  // Every `${VAR:?...}` fails `docker compose up` before containers even start unless
  // VAR has a non-empty value in `.env` (or `.env.example` when copied directly).
  const requiredVars = [
    ...compose.matchAll(/\$\{([A-Z0-9_]+):\?[^}]*\}/gu),
  ].map((m) => m[1]);

  for (const key of requiredVars) {
    const val = (envExample[key] ?? "").trim();
    assert.ok(
      val.length > 0,
      `docker-compose.yml requires ${key} via \${${key}:?...}, which is missing/empty in .env.example and blocks clean quickstart`,
    );
  }
});

test("docker-compose.yml keeps kira-core isolated from POLICY_ADMIN_TOKEN and gateway-secrets", () => {
  const compose = read("docker-compose.yml");
  const coreBlock =
    /^\s{2}kira-core:\n([\s\S]*?)(?=^\s{2}[a-z0-9-]+:|^\S)/mu.exec(
      compose,
    )?.[1];
  assert.ok(coreBlock, "kira-core service block not found");
  assert.match(coreBlock, /read_only:\s*true/u);
  assert.match(coreBlock, /\/app\/node_modules\/\.cache/u);
  assert.match(coreBlock, /POLICY_ADMIN_TOKEN:\s*""/u);
  assert.doesNotMatch(coreBlock, /kira-internal-admin/u);
  assert.doesNotMatch(coreBlock, /gateway-secrets/u);
});

test("install.ps1 generates all 4 internal secrets and references kira-core", () => {
  const ps1 = read("install.ps1");
  for (const key of [
    "POLICY_AGENT_TOKEN",
    "POLICY_ADMIN_TOKEN",
    "TELEGRAM_WEBHOOK_SECRET_TOKEN",
    "ASSISTANT_BEARER",
  ]) {
    assert.ok(
      ps1.includes(`"${key}"`),
      `install.ps1 must initialize ${key} in .env`,
    );
  }
  assert.ok(
    ps1.includes("docker compose exec kira-core claude auth login"),
    "install.ps1 must reference kira-core service name",
  );
});
