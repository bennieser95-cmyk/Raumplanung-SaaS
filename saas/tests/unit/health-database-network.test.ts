// @vitest-environment node
import { createServer, type Server, type Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";

vi.mock("server-only", () => ({}));

import { pingDatabase } from "@/lib/db/client";

describe("database health probe with stalled connections", () => {
  let server: Server;
  let queryReceived = false;
  const sockets = new Set<Socket>();

  async function listen(completeHandshake: boolean) {
    server = createServer((socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      if (completeHandshake) {
        socket.once("data", () => {
          socket.once("data", () => { queryReceived = true; });
          socket.write(Buffer.from([
            0x52, 0, 0, 0, 8, 0, 0, 0, 0,
            0x5a, 0, 0, 0, 5, 0x49,
          ]));
        });
      }
      socket.resume();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test address");
    vi.stubEnv("DATABASE_URL", `postgresql://test@127.0.0.1:${address.port}/test`);
  }

  afterEach(async () => {
    const globalDb = globalThis as { healthPool?: Pool };
    await globalDb.healthPool?.end();
    delete globalDb.healthPool;
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    queryReceived = false;
  });

  it("times out stalled connections and removes waiting acquisitions", async () => {
    await listen(false);
    const signal = new AbortController().signal;
    const results = await Promise.allSettled([pingDatabase(signal), pingDatabase(signal)]);

    expect(results.map((result) => result.status)).toEqual(["rejected", "rejected"]);
    const pool = (globalThis as { healthPool?: Pool }).healthPool!;
    expect(pool.waitingCount).toBe(0);
    await vi.waitFor(() => {
      expect(pool.totalCount).toBe(0);
      expect(sockets.size).toBe(0);
    }, { timeout: 2_000 });
  });

  it("closes a connection when a stalled query is aborted", async () => {
    await listen(true);
    const controller = new AbortController();
    const pending = pingDatabase(controller.signal);
    await vi.waitFor(() => expect(queryReceived).toBe(true));
    controller.abort();

    await expect(pending).rejects.toThrow();
    const pool = (globalThis as { healthPool?: Pool }).healthPool!;
    await vi.waitFor(() => {
      expect(pool.totalCount).toBe(0);
      expect(sockets.size).toBe(0);
    });
  });

  it("closes a connection when a stalled query reaches its own deadline", async () => {
    await listen(true);
    vi.stubEnv("DATABASE_URL", `${process.env.DATABASE_URL}?query_timeout=60000&statement_timeout=0`);
    await expect(pingDatabase(new AbortController().signal)).rejects.toThrow();

    const pool = (globalThis as { healthPool?: Pool }).healthPool!;
    await vi.waitFor(() => {
      expect(queryReceived).toBe(true);
      expect(pool.totalCount).toBe(0);
      expect(sockets.size).toBe(0);
    });
  });
});
