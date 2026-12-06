// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => {
  const query = { select: vi.fn(), eq: vi.fn(), limit: vi.fn() };
  const supabase = {
    auth: { exchangeCodeForSession: vi.fn(), verifyOtp: vi.fn() },
    rpc: vi.fn(),
    from: vi.fn(),
  };
  return { query, supabase, createClient: vi.fn() };
});

vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("server-only", () => ({}));

import { GET } from "@/app/auth/callback/route";

const user = {
  id: "user-1",
  email: "person@example.test",
  email_confirmed_at: "2026-01-01T00:00:00Z",
};

function callback(query: string) {
  return GET(new NextRequest(`https://app.example.test/auth/callback?${query}`));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.createClient.mockResolvedValue(mocks.supabase);
  mocks.supabase.auth.exchangeCodeForSession.mockResolvedValue({
    data: { user, session: {}, redirectType: null },
    error: null,
  });
  mocks.supabase.auth.verifyOtp.mockResolvedValue({ data: { user, session: {} }, error: null });
  mocks.supabase.rpc.mockResolvedValue({ error: null });
  mocks.supabase.from.mockReturnValue(mocks.query);
  mocks.query.select.mockReturnValue(mocks.query);
  mocks.query.eq.mockReturnValue(mocks.query);
  mocks.query.limit.mockResolvedValue({ data: [{ id: "membership-1" }], error: null });
});

describe("email authentication callback", () => {
  it("enters the dashboard after a confirmed user's active membership is checked", async () => {
    const response = await callback("code=example-code&next=https%3A%2F%2Fother.example.test");

    expect(response.headers.get("location")).toBe("https://app.example.test/dashboard");
    expect(mocks.createClient).toHaveBeenCalledWith({ cookieWrites: "required" });
    expect(mocks.query.eq).toHaveBeenCalledWith("active", true);
  });

  it("requires an active membership after a successful confirmation", async () => {
    mocks.query.limit.mockResolvedValue({ data: [], error: null });

    const response = await callback("code=example-code");

    expect(response.headers.get("location")).toBe("https://app.example.test/anmelden?error=membership");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("expires")).toBe("0");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(mocks.query.eq).toHaveBeenCalledWith("user_id", user.id);
  });

  it("preserves an invitation when a confirmation code cannot be exchanged", async () => {
    const invitation = "a".repeat(64);
    mocks.supabase.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: null }, error: { message: "expired" } });

    const response = await callback(`code=expired&invitation=${invitation}`);

    expect(response.headers.get("location")).toBe(`https://app.example.test/einladung/${invitation}?error=callback`);
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it("redeems a valid invitation after successful confirmation", async () => {
    const invitation = "a".repeat(64);

    const response = await callback(`code=example-code&invitation=${invitation}`);

    expect(response.headers.get("location")).toBe("https://app.example.test/dashboard");
    expect(mocks.supabase.rpc).toHaveBeenCalledWith("accept_invitation", { p_token: invitation });
    expect(mocks.supabase.rpc).not.toHaveBeenCalledWith("bootstrap_workspace");
  });

  it("does not redeem an invitation for an unconfirmed callback user", async () => {
    const invitation = "a".repeat(64);
    mocks.supabase.auth.exchangeCodeForSession.mockResolvedValue({
      data: { user: { ...user, email_confirmed_at: null }, session: {}, redirectType: null },
      error: null,
    });

    const response = await callback(`code=example-code&invitation=${invitation}`);

    expect(response.headers.get("location")).toBe(`https://app.example.test/einladung/${invitation}?error=callback`);
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it("shows an invitation error if redemption fails", async () => {
    const invitation = "a".repeat(64);
    mocks.supabase.rpc.mockResolvedValue({ error: { message: "invitation rejected" } });

    const response = await callback(`code=example-code&invitation=${invitation}`);

    expect(response.headers.get("location")).toBe(`https://app.example.test/einladung/${invitation}?error=invitation`);
  });

  it("reports a thrown invitation request as unavailable rather than invalid", async () => {
    const invitation = "a".repeat(64);
    mocks.supabase.rpc.mockRejectedValue(new Error("provider-internal-details"));

    const response = await callback(`code=example-code&invitation=${invitation}`);

    expect(response.headers.get("location")).toBe(`https://app.example.test/einladung/${invitation}?error=invitation-unavailable`);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("recognizes the recovery type returned by the PKCE exchange", async () => {
    mocks.supabase.auth.exchangeCodeForSession.mockResolvedValue({
      data: { user, session: {}, redirectType: "recovery" },
      error: null,
    });

    const response = await callback("code=recovery-code");

    expect(response.headers.get("location")).toBe("https://app.example.test/passwort-zuruecksetzen");
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it("does not classify a signup code as recovery from an untrusted query parameter", async () => {
    const response = await callback("code=example-code&flow=recovery&type=recovery");

    expect(response.headers.get("location")).toBe("https://app.example.test/dashboard");
    expect(mocks.query.eq).toHaveBeenCalledWith("user_id", user.id);
  });

  it("recognizes a recovery token without relying on a flow query parameter", async () => {
    const response = await callback("token_hash=example-hash&type=recovery");

    expect(response.headers.get("location")).toBe("https://app.example.test/passwort-zuruecksetzen");
    expect(mocks.supabase.auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "example-hash", type: "recovery" });
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it("allows an active member through if bootstrap is unavailable", async () => {
    mocks.supabase.rpc.mockResolvedValue({ error: { message: "bootstrap failed" } });

    const response = await callback("token_hash=example-hash&type=email");

    expect(mocks.supabase.auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "example-hash", type: "email" });
    expect(response.headers.get("location")).toBe("https://app.example.test/dashboard");
  });

  it.each([0, 503])("reports bootstrap status %s as unavailable when membership is absent", async (status) => {
    mocks.supabase.rpc.mockResolvedValue({ status, error: { message: "bootstrap failed" } });
    mocks.query.limit.mockResolvedValue({ data: [], error: null });

    const response = await callback("code=example-code");

    expect(response.headers.get("location")).toBe("https://app.example.test/anmelden?error=workspace");
  });

  it("reports the expected invitation requirement as a missing membership", async () => {
    mocks.supabase.rpc.mockResolvedValue({
      status: 403,
      error: { code: "42501", message: "invitation required" },
    });
    mocks.query.limit.mockResolvedValue({ data: [], error: null });

    const response = await callback("code=example-code");

    expect(response.headers.get("location")).toBe("https://app.example.test/anmelden?error=membership");
  });

  it("turns a thrown callback failure into a safe, non-cacheable error redirect", async () => {
    mocks.supabase.auth.exchangeCodeForSession.mockRejectedValue(new Error("network failure"));

    const response = await callback("code=example-code");

    expect(response.headers.get("location")).toBe("https://app.example.test/anmelden?error=callback");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("does not redeem an unknown OTP type", async () => {
    const response = await callback("token_hash=example-hash&type=unknown");

    expect(response.headers.get("location")).toBe("https://app.example.test/anmelden?error=callback");
    expect(mocks.supabase.auth.verifyOtp).not.toHaveBeenCalled();
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });
});
