// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  on: vi.fn(),
  poolOptions: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("pg", () => ({
  Pool: class {
    constructor(options: unknown) { mocks.poolOptions(options); }
    connect = mocks.connect;
    on = mocks.on;
  },
}));

import { pingDatabase } from "@/lib/db/client";

describe("database health probe", () => {
  beforeEach(() => {
    delete (globalThis as { healthPool?: unknown }).healthPool;
    vi.stubEnv("DATABASE_URL", "postgresql://localhost/app");
    mocks.connect.mockReset();
    mocks.on.mockReset();
    mocks.poolOptions.mockReset();
  });

  afterEach(() => {
    delete (globalThis as { healthPool?: unknown }).healthPool;
  });

  it("uses a separate bounded pool and releases a successful query", async () => {
    const client = { query: vi.fn().mockResolvedValue({}), release: vi.fn() };
    mocks.connect.mockResolvedValue(client);

    await pingDatabase(new AbortController().signal);
    await pingDatabase(new AbortController().signal);

    expect(mocks.poolOptions).toHaveBeenCalledOnce();
    expect(mocks.poolOptions).toHaveBeenCalledWith(expect.objectContaining({
      max: 1, connectionTimeoutMillis: 800, query_timeout: 800, statement_timeout: 800,
    }));
    expect(client.query).toHaveBeenCalledWith("SELECT 1");
    expect(client.release).toHaveBeenCalledWith(false);
    expect(mocks.on).toHaveBeenCalledWith("error", expect.any(Function));
  });

  it("discards the connection when a running query is aborted", async () => {
    const client = { query: vi.fn().mockReturnValue(new Promise(() => {})), release: vi.fn() };
    mocks.connect.mockResolvedValue(client);
    const controller = new AbortController();
    const pending = pingDatabase(controller.signal);
    await vi.waitFor(() => expect(client.query).toHaveBeenCalledOnce());

    controller.abort();

    await expect(pending).rejects.toThrow();
    expect(client.release).toHaveBeenCalledOnce();
    expect(client.release).toHaveBeenCalledWith(true);
  });

  it("discards a connection acquired after abort without running a query", async () => {
    const client = { query: vi.fn(), release: vi.fn() };
    let acquire!: (value: typeof client) => void;
    mocks.connect.mockReturnValue(new Promise((resolve) => { acquire = resolve; }));
    const controller = new AbortController();
    const pending = pingDatabase(controller.signal);

    controller.abort();
    acquire(client);

    await expect(pending).rejects.toThrow();
    expect(client.query).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalledWith(true);
  });

  it("discards a connection when the query succeeds just before abort", async () => {
    let finish!: () => void;
    const client = {
      query: vi.fn().mockReturnValue(new Promise<void>((resolve) => { finish = resolve; })),
      release: vi.fn(),
    };
    mocks.connect.mockResolvedValue(client);
    const controller = new AbortController();
    const pending = pingDatabase(controller.signal);
    await vi.waitFor(() => expect(client.query).toHaveBeenCalledOnce());

    finish();
    controller.abort();

    await expect(pending).rejects.toThrow();
    expect(client.release).toHaveBeenCalledWith(true);
  });

  it("discards a connection when the query times out", async () => {
    const client = { query: vi.fn().mockRejectedValue(new Error("query timeout")), release: vi.fn() };
    mocks.connect.mockResolvedValue(client);

    await expect(pingDatabase(new AbortController().signal)).rejects.toThrow();
    expect(client.release).toHaveBeenCalledWith(true);
  });

  it("does not start an already aborted probe", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(pingDatabase(controller.signal)).rejects.toThrow();
    expect(mocks.connect).not.toHaveBeenCalled();
    expect(mocks.poolOptions).not.toHaveBeenCalled();
  });
});
