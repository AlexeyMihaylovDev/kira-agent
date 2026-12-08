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

function serviceBlock(compose: string, name: string): string {
  const block = new RegExp(
    String.raw`^\s{2}${name}:\n([\s\S]*?)(?=^\s{2}[a-z0-9-]+:|^\S)`,
    "mu",
  ).exec(compose)?.[1];
  assert.ok(block, `${name} service block not found`);
  return block;
}

test("kira-core has no direct internet: internal network only, outbound via kira-egress", () => {
  const compose = read("docker-compose.yml");
  const core = serviceBlock(compose, "kira-core");
  const coreNetworks = /networks:\n((?:\s{6}- .+\n)+)/u.exec(core)?.[1] ?? "";
  assert.deepEqual(
    coreNetworks
      .trim()
      .split("\n")
      .map((l) => l.trim()),
    ["- kira-internal"],
  );
  assert.match(
    compose,
    /^networks:\n\s+#[^\n]*\n\s{2}kira-internal:\n\s{4}internal: true/mu,
  );
  for (const key of [
    "HTTPS_PROXY",
    "https_proxy",
    "HTTP_PROXY",
    "http_proxy",
  ]) {
    assert.match(core, new RegExp(`\\b${key}: http://kira-egress:3128`, "u"));
  }
  assert.match(core, /NODE_USE_ENV_PROXY: "1"/u);
  assert.match(core, /KIRA_WEB_FETCH_URL: http:\/\/kira-egress:8726/u);

  // The egress container holds no secrets: no env_file, no volumes, no tokens.
  const egress = serviceBlock(compose, "kira-egress").replace(
    /^\s*#.*$/gmu,
    "",
  );
  assert.doesNotMatch(
    egress,
    /env_file|volumes:|TOKEN|API_KEY|gateway-secrets/u,
  );
  assert.match(egress, /read_only: true/u);
});

test("the image ships no curl", () => {
  const dockerfile = read("Dockerfile");
  const withoutComments = dockerfile.replace(/^#.*$/gmu, "");
  const installBlocks = [
    ...withoutComments.matchAll(
      /^RUN\s+(?:[^\n]*\\\n)*[^\n]*(?:apk add|apt-get install)(?:[^\n]*\\\n)*[^\n]*/gmu,
    ),
  ].map((m) => m[0]);
  assert.ok(installBlocks.length > 0, "package install block not found");
  for (const block of installBlocks) {
    assert.doesNotMatch(block, /\bcurl\b/u);
  }
  assert.doesNotMatch(
    withoutComments,
    /\bcurl\s+-/u,
    "no curl invocations outside comments",
  );
  assert.doesNotMatch(
    read("docker/entrypoint.sh").replace(/^\s*#.*$/gmu, ""),
    /\bcurl\s/u,
  );
});
