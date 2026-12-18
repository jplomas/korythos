import { assert } from "chai";
import { EventEmitter } from "events";
import http from "http";
import WebSocket from "ws";

import {
  HTTP_BODY_LIMIT,
  isHostAllowed,
  isOriginAllowed,
  WS_MESSAGE_LIMIT,
} from "../../../../src/internal/buidler-evm/jsonrpc/access";
import { JsonRpcServer } from "../../../../src/internal/buidler-evm/jsonrpc/server";

class ChainIdProvider extends EventEmitter {
  public calls = 0;

  public async send(method: string): Promise<any> {
    this.calls += 1;
    if (method !== "qrl_chainId") {
      throw new Error(`unexpected ${method}`);
    }
    return "0x539";
  }
}

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function request(
  port: number,
  options: {
    method?: string;
    headers?: http.OutgoingHttpHeaders;
    body?: string;
  }
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method: options.method ?? "POST",
        headers: { "Content-Type": "application/json", ...options.headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode!,
            headers: res.headers,
            body: Buffer.concat(chunks).toString(),
          })
        );
      }
    );
    req.on("error", reject);
    req.end(options.body);
  });
}

const CHAIN_ID = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "qrl_chainId",
  params: [],
});

// How a WebSocket that is asked for with these headers ends: open, or the
// status it is refused with.
function openWs(
  port: number,
  headers: { [name: string]: string }
): Promise<"open" | number> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, { headers });
    ws.on("open", () => {
      ws.close();
      resolve("open");
    });
    ws.on("unexpected-response", (_req, res) => {
      res.resume();
      resolve(res.statusCode!);
    });
    ws.on("error", () => undefined);
  });
}

describe("QRL JSON-RPC access", function () {
  describe("the origin of a page", function () {
    const config = { hostname: "localhost" };

    it("is not asked of what is no browser", function () {
      assert.isTrue(isOriginAllowed(undefined, config));
    });

    it("may be this machine", function () {
      for (const origin of [
        "http://localhost",
        "http://localhost:3000",
        "https://localhost:8443",
        "http://LOCALHOST:3000",
        "http://app.localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.8.9.10",
        "http://[::1]:3000",
      ]) {
        assert.isTrue(isOriginAllowed(origin, config), origin);
      }
    });

    it("is no other machine, and nothing that only looks like this one", function () {
      for (const origin of [
        "https://evil.example",
        "http://localhost.evil.example",
        "http://evil-localhost:3000",
        "http://127.0.0.1.evil.example",
        "http://1270.0.0.1",
        "null",
        "",
        "file://",
        "chrome-extension://abcdefgh",
        "localhost",
      ]) {
        assert.isFalse(isOriginAllowed(origin, config), origin);
      }
    });

    it("may be one the node was told of, and only that one", function () {
      const told = {
        hostname: "localhost",
        allowedOrigins: ["https://app.example"],
      };
      assert.isTrue(isOriginAllowed("https://app.example", told));
      assert.isTrue(isOriginAllowed("https://APP.example", told));
      assert.isFalse(isOriginAllowed("http://app.example", told));
      assert.isFalse(isOriginAllowed("https://app.example:8443", told));
      assert.isFalse(isOriginAllowed("https://app.example.evil.example", told));
      assert.isTrue(
        isOriginAllowed("https://evil.example", {
          hostname: "localhost",
          allowedOrigins: ["*"],
        })
      );
    });
  });

  describe("the host a request names", function () {
    const config = { hostname: "localhost" };

    it("is this machine, or an address", function () {
      for (const host of [
        undefined,
        "localhost",
        "localhost:8545",
        "LOCALHOST:8545",
        "127.0.0.1:8545",
        "192.168.1.20:8545",
        "[::1]:8545",
        "[::1]",
      ]) {
        assert.isTrue(isHostAllowed(host, config), String(host));
      }
    });

    it("is no name another machine gave to this one", function () {
      for (const host of [
        "evil.example",
        "evil.example:8545",
        "localhost.evil.example:8545",
        "127.0.0.1.evil.example",
        "localhost@evil.example",
        "[::1",
        "[::1]evil",
        "local host",
      ]) {
        assert.isFalse(isHostAllowed(host, config), host);
      }
    });

    it("may be a name the node was told it goes by", function () {
      assert.isTrue(
        isHostAllowed("devbox.lan:8545", {
          hostname: "localhost",
          allowedHosts: ["devbox.lan"],
        })
      );
      assert.isTrue(
        isHostAllowed("devbox.lan:8545", { hostname: "devbox.lan" })
      );
      assert.isTrue(
        isHostAllowed("anything.example", {
          hostname: "localhost",
          allowedHosts: ["*"],
        })
      );
    });
  });

  describe("a node that is asked", function () {
    let server: JsonRpcServer;
    let provider: ChainIdProvider;
    let port: number;

    beforeEach(async function () {
      provider = new ChainIdProvider();
      server = new JsonRpcServer({
        hostname: "127.0.0.1",
        port: 0,
        provider: provider as any,
        allowedOrigins: ["https://app.example"],
      });
      port = (await server.listen()).port;
    });

    afterEach(async function () {
      await server.close();
    });

    it("answers what is no browser, and names no origin for it", async function () {
      const reply = await request(port, { body: CHAIN_ID });
      assert.equal(reply.status, 200);
      assert.equal(JSON.parse(reply.body).result, "0x539");
      assert.isUndefined(reply.headers["access-control-allow-origin"]);
    });

    it("answers a page of this machine and names its origin, not every origin", async function () {
      const origin = "http://localhost:3000";
      const reply = await request(port, {
        body: CHAIN_ID,
        headers: { Origin: origin },
      });
      assert.equal(reply.status, 200);
      assert.equal(reply.headers["access-control-allow-origin"], origin);
      assert.equal(reply.headers.vary, "Origin");

      const preflight = await request(port, {
        method: "OPTIONS",
        headers: {
          Origin: origin,
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "content-type",
        },
      });
      assert.equal(preflight.status, 200);
      assert.equal(preflight.headers["access-control-allow-origin"], origin);
      assert.equal(
        preflight.headers["access-control-allow-headers"],
        "Content-Type"
      );
    });

    it("answers a page it was told of", async function () {
      const reply = await request(port, {
        body: CHAIN_ID,
        headers: { Origin: "https://app.example" },
      });
      assert.equal(reply.status, 200);
      assert.equal(
        reply.headers["access-control-allow-origin"],
        "https://app.example"
      );
    });

    it("does not answer any other page, nor run what it asks", async function () {
      for (const method of ["POST", "OPTIONS", "GET"]) {
        const reply = await request(port, {
          method,
          body: method === "POST" ? CHAIN_ID : undefined,
          headers: { Origin: "https://evil.example" },
        });
        assert.equal(reply.status, 403, method);
        assert.isUndefined(reply.headers["access-control-allow-origin"]);
        assert.notInclude(reply.body, "0x539");
      }
      assert.equal(provider.calls, 0);
    });

    it("does not answer under a name another machine gave it", async function () {
      const reply = await request(port, {
        body: CHAIN_ID,
        headers: { Host: `evil.example:${port}` },
      });
      assert.equal(reply.status, 403);
      assert.equal(provider.calls, 0);
    });

    it("opens a WebSocket for what is no browser and for a page of this machine", async function () {
      assert.equal(await openWs(port, {}), "open");
      assert.equal(
        await openWs(port, { Origin: "http://localhost:3000" }),
        "open"
      );
      assert.equal(
        await openWs(port, { Origin: "https://app.example" }),
        "open"
      );
    });

    it("opens no WebSocket for any other page, or under another name", async function () {
      assert.equal(await openWs(port, { Origin: "https://evil.example" }), 401);
      assert.equal(await openWs(port, { Origin: "null" }), 401);
      assert.equal(await openWs(port, { Host: "evil.example" }), 401);
    });

    it("closes a WebSocket that sends more than go-qrl reads, and goes on", async function () {
      this.timeout(20000);

      const ws = new WebSocket(`ws://127.0.0.1:${port}`);
      await new Promise((resolve, reject) => {
        ws.once("open", resolve);
        ws.once("error", reject);
      });

      const closed = new Promise<number>((resolve) => {
        ws.once("close", (code: number) => resolve(code));
        // The node may close while this is still being written.
        ws.on("error", () => undefined);
      });
      ws.send(Buffer.alloc(WS_MESSAGE_LIMIT + 1, 0x20));

      // 1009: the message is too big.
      assert.equal(await closed, 1009);

      // Only that connection is closed: the node is there for the next.
      assert.equal(await openWs(port, {}), "open");
      const after = await request(port, {});
      assert.equal(after.status, 200);
    });

    it("reads no request over HTTP that is larger than go-qrl reads", async function () {
      const reply = await request(port, {
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "qrl_chainId",
          params: ["0".repeat(HTTP_BODY_LIMIT)],
        }),
      });
      assert.equal(reply.status, 413);
      assert.equal(provider.calls, 0);
    });
  });
});
