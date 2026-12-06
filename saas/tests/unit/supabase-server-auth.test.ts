// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  createServerClient: vi.fn((...args: unknown[]) => args),
  store: { getAll: vi.fn(), set: vi.fn() },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createServerClient }));

import { createClient } from "@/lib/supabase/server";

function cookieAdapter() {
  return mocks.createServerClient.mock.calls[0][2] as {
    cookies: { setAll(values: { name: string; value: string; options: object }[]): void };
    cookieOptions: { httpOnly: boolean; secure: boolean; sameSite: string };
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "example-publishable-key");
  mocks.cookies.mockResolvedValue(mocks.store);
  mocks.store.getAll.mockReturnValue([]);
});

describe("Supabase SSR auth cookies", () => {
  it("does not hide cookie-write failures in an auth action or callback", async () => {
    mocks.store.set.mockImplementation(() => { throw new Error("cookie write failed"); });
    await createClient({ cookieWrites: "required" });

    expect(() => cookieAdapter().cookies.setAll([{ name: "session", value: "example", options: {} }]))
      .toThrow("cookie write failed");
  });

  it("still permits read-only Server Components and secure production cookies", async () => {
    vi.stubEnv("NODE_ENV", "production");
    mocks.store.set.mockImplementation(() => { throw new Error("read-only"); });
    await createClient();

    expect(() => cookieAdapter().cookies.setAll([{ name: "session", value: "example", options: {} }])).not.toThrow();
    expect(cookieAdapter().cookieOptions).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax" });
  });
});
