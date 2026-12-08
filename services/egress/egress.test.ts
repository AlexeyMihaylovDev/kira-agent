/* eslint-disable @typescript-eslint/no-floating-promises -- Node test runner owns registrations. */
import assert from "node:assert/strict";
import { createServer, request, type Server } from "node:http";
import { connect, createServer as createTcpServer } from "node:net";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { remoteWebFetch } from "../../agent/lib/remote-web-fetch.ts";
import {
  buildAllowlist,
  DEFAULT_EGRESS_HOSTS,
  EgressAllowlist,
  parseTarget,
} from "./allowlist.ts";
import {
  createWebFetchService,
  parseWebFetchRequest,
} from "./fetch-service.ts";
import {
  createEgressProxy,
  parseConnectAuthority,
  type EgressLogEntry,
} from "./proxy.ts";

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

/** Отправляет CONNECT и возвращает строку статуса ответа прокси. */
function connectThrough(proxyPort: number, authority: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const sock = connect(proxyPort, "127.0.0.1", () => {
      sock.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`);
    });
    let buf = "";
    sock.on("data", (d: Buffer) => {
      buf += d.toString("utf8");
      if (buf.includes("\r\n")) {
        sock.destroy();
        resolve(buf.split("\r\n")[0]);
      }
    });
    sock.on("error", reject);
  });
}

test("parseTarget reads host, host:port and URLs; rejects junk", () => {
  assert.deepEqual(parseTarget("GitHub.com"), {
    host: "github.com",
    port: 443,
  });
  assert.deepEqual(parseTarget("git.example.org:8443"), {
    host: "git.example.org",
    port: 8443,
  });
  assert.deepEqual(parseTarget("http://host.docker.internal:11434/v1"), {
    host: "host.docker.internal",
    port: 11434,
  });
  assert.deepEqual(parseTarget("https://api.example.com/v1"), {
    host: "api.example.com",
    port: 443,
  });
  assert.deepEqual(parseTarget("http://172.17.0.1/mcp"), {
    host: "172.17.0.1",
    port: 80,
  });
  assert.equal(parseTarget(""), null);
  assert.equal(parseTarget("ftp://x.com"), null);
  assert.equal(parseTarget("bad host"), null);
  assert.equal(parseTarget("x.com:99999"), null);
});

test("allowlist is exact on host and port; env adds owner endpoints", () => {
  const list = buildAllowlist({
    CUSTOM_BASE_URL: "http://host.docker.internal:11434/v1",
    KIRA_EGRESS_ALLOW: "github.com, git.example.org:8443 ,",
  });
  assert.ok(list.allows("api.telegram.org", 443));
  assert.ok(list.allows("API.TELEGRAM.ORG.", 443));
  assert.ok(list.allows("host.docker.internal", 11434));
  assert.ok(list.allows("github.com", 443));
  assert.ok(list.allows("git.example.org", 8443));
  // Not by port, not by subdomain, not by suffix.
  assert.equal(list.allows("api.telegram.org", 80), false);
  assert.equal(list.allows("evil.api.telegram.org", 443), false);
  assert.equal(list.allows("api.telegram.org.evil.net", 443), false);
  assert.equal(list.allows("gist.github.com", 443), false);
  assert.equal(list.allows("attacker.example", 443), false);

  const none = buildAllowlist({ KIRA_EGRESS_DEFAULTS: "off" });
  assert.equal(none.list().length, 0);
  assert.equal(
    buildAllowlist({}).list().length,
    new Set(DEFAULT_EGRESS_HOSTS).size,
  );
});

test("parseConnectAuthority handles host:port and [ipv6]:port only", () => {
  assert.deepEqual(parseConnectAuthority("api.x.com:443"), {
    host: "api.x.com",
    port: 443,
  });
  assert.deepEqual(parseConnectAuthority("[::1]:8443"), {
    host: "::1",
    port: 8443,
  });
  assert.equal(parseConnectAuthority("api.x.com"), null);
  assert.equal(parseConnectAuthority("a:b:c"), null);
});

test("CONNECT tunnels only to allow-listed host:port and logs every decision", async () => {
  const upstream = createTcpServer((s) => {
    s.on("data", (d: Buffer) => s.write(`echo:${d.toString("utf8")}`));
  });
  const upPort = await new Promise<number>((resolve) => {
    upstream.listen(0, "127.0.0.1", () =>
      resolve((upstream.address() as AddressInfo).port),
    );
  });
  const log: EgressLogEntry[] = [];
  const proxy = createEgressProxy({
    allowlist: new EgressAllowlist([{ host: "127.0.0.1", port: upPort }]),
    log: (e) => log.push(e),
  });
  const proxyPort = await listen(proxy);
  try {
    assert.match(
      await connectThrough(proxyPort, `127.0.0.1:${upPort}`),
      /^HTTP\/1\.1 200/u,
    );
    assert.match(
      await connectThrough(proxyPort, `127.0.0.1:${upPort + 1}`),
      /^HTTP\/1\.1 403/u,
    );
    assert.match(
      await connectThrough(proxyPort, "attacker.example:443"),
      /^HTTP\/1\.1 403/u,
    );
    assert.match(
      await connectThrough(proxyPort, "nonsense"),
      /^HTTP\/1\.1 400/u,
    );

    // Data really flows through an allowed tunnel.
    const echoed = await new Promise<string>((resolve, reject) => {
      const sock = connect(proxyPort, "127.0.0.1", () => {
        sock.write(`CONNECT 127.0.0.1:${upPort} HTTP/1.1\r\n\r\n`);
      });
      let buf = "";
      sock.on("data", (d: Buffer) => {
        buf += d.toString("utf8");
        if (buf.includes("\r\n\r\n") && !buf.includes("echo:")) {
          sock.write("ping");
        }
        if (buf.includes("echo:ping")) {
          sock.destroy();
          resolve(buf);
        }
      });
      sock.on("error", reject);
    });
    assert.match(echoed, /echo:ping/u);

    assert.deepEqual(
      log.map((e) => `${e.kind}:${e.host}:${e.port}:${e.verdict}`).slice(0, 3),
      [
        `connect:127.0.0.1:${upPort}:allowed`,
        `connect:127.0.0.1:${upPort + 1}:denied`,
        "connect:attacker.example:443:denied",
      ],
    );
  } finally {
    await close(proxy);
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});

test("plain http forwarding obeys the same allowlist and strips proxy headers", async () => {
  let seenHeaders: Record<string, unknown> = {};
  const upstream = createServer((req, res) => {
    seenHeaders = req.headers;
    res.end(`hello ${req.url ?? ""}`);
  });
  const upPort = await listen(upstream);
  const proxy = createEgressProxy({
    allowlist: new EgressAllowlist([{ host: "127.0.0.1", port: upPort }]),
    log: () => undefined,
  });
  const proxyPort = await listen(proxy);
  const viaProxy = (url: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port: proxyPort,
          path: url,
          headers: { "proxy-authorization": "Basic x", "x-keep": "1" },
        },
        (res) => {
          let body = "";
          res.on("data", (d: Buffer) => (body += d.toString("utf8")));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
        },
      );
      req.on("error", reject);
      req.end();
    });
  try {
    const ok = await viaProxy(`http://127.0.0.1:${upPort}/mcp?q=1`);
    assert.equal(ok.status, 200);
    assert.equal(ok.body, "hello /mcp?q=1");
    assert.equal(seenHeaders["proxy-authorization"], undefined);
    assert.equal(seenHeaders["x-keep"], "1");
    assert.equal((await viaProxy("http://attacker.example/x")).status, 403);
    assert.equal((await viaProxy("/relative")).status, 400);
  } finally {
    await close(proxy);
    await close(upstream);
  }
});

test("parseWebFetchRequest accepts only the web_fetch tool's own fields", () => {
  assert.deepEqual(
    parseWebFetchRequest({ url: "https://a.b", format: "text" }),
    {
      url: "https://a.b",
      format: "text",
    },
  );
  assert.ok(
    "error" in parseWebFetchRequest({ url: "https://a.b", method: "POST" }),
  );
  assert.ok("error" in parseWebFetchRequest({ url: "https://a.b", body: "x" }));
  assert.ok(
    "error" in parseWebFetchRequest({ url: "https://a.b", format: "pdf" }),
  );
  assert.ok(
    "error" in parseWebFetchRequest({ url: `https://${"a".repeat(5000)}` }),
  );
  assert.ok("error" in parseWebFetchRequest([]));
});

test("web_fetch service runs the executor and the core client returns its result or throws", async () => {
  const calls: unknown[] = [];
  const service = createWebFetchService({
    log: () => undefined,
    execute: (input) => {
      calls.push(input);
      if (input.url.includes("fail")) {
        return Promise.reject(new Error("private address refused"));
      }
      return Promise.resolve({
        content: "page",
        contentType: "text/html",
        status: 200,
        truncated: false,
        url: input.url,
      });
    },
  });
  const port = await listen(service);
  const base = `http://127.0.0.1:${port}`;
  try {
    const result = (await remoteWebFetch(base, {
      url: "https://ok.example/",
      format: "markdown",
    })) as { content: string; url: string };
    assert.equal(result.content, "page");
    assert.deepEqual(calls[0], {
      url: "https://ok.example/",
      format: "markdown",
    });

    await assert.rejects(
      remoteWebFetch(base, { url: "https://fail.example/" }),
      /private address refused/u,
    );
    await assert.rejects(
      remoteWebFetch(base, { url: "https://x.example/", method: "POST" }),
      /лишние поля/u,
    );
    await assert.rejects(
      remoteWebFetch("http://127.0.0.1:1", { url: "https://x.example/" }),
      /kira-egress/u,
    );
    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200);
  } finally {
    await close(service);
  }
});

test("clients that reset the connection never crash the proxy", async () => {
  const proxy = createEgressProxy({
    allowlist: new EgressAllowlist([{ host: "127.0.0.1", port: 9 }]),
    log: () => undefined,
  });
  const proxyPort = await listen(proxy);
  try {
    // Reset right after a 403, mid-request, and while an allowed dial is pending.
    for (const payload of [
      "CONNECT attacker.example:443 HTTP/1.1\r\n\r\n",
      "CONNECT 127.0.0.1:9 HTTP/1.1\r\n\r\n",
      "GET http://attacker.example/ HTTP/1.1\r\nHost: x\r\n\r\n",
      "CONNECT half",
    ]) {
      await new Promise<void>((resolve) => {
        const sock = connect(proxyPort, "127.0.0.1", () => {
          sock.write(payload);
          setTimeout(() => {
            sock.resetAndDestroy();
            resolve();
          }, 5);
        });
        sock.on("error", () => resolve());
      });
    }
    await new Promise((r) => setTimeout(r, 50));
    // Still serving.
    assert.match(
      await connectThrough(proxyPort, "attacker.example:443"),
      /^HTTP\/1\.1 403/u,
    );
  } finally {
    await close(proxy);
  }
});
