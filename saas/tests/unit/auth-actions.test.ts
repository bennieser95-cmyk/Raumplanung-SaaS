// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    limit: vi.fn(),
  };
  const supabase = {
    auth: {
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      resend: vi.fn(),
      getUser: vi.fn(),
      updateUser: vi.fn(),
      signOut: vi.fn(),
    },
    rpc: vi.fn(),
    from: vi.fn(),
  };
  return { query, supabase, createClient: vi.fn(), redirect: vi.fn() };
});

vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("server-only", () => ({}));

import { authAction, signOut } from "@/app/(auth)/actions";

const user = {
  id: "user-1",
  email: "person@example.test",
  email_confirmed_at: "2026-01-01T00:00:00Z",
};

function form(action: string, values: Record<string, string> = {}) {
  const data = new FormData();
  data.set("action", action);
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
  mocks.createClient.mockResolvedValue(mocks.supabase);
  mocks.redirect.mockImplementation((destination: string) => {
    throw new Error(`REDIRECT ${destination}`);
  });
  mocks.supabase.auth.signInWithPassword.mockResolvedValue({ data: { user, session: {} }, error: null });
  mocks.supabase.auth.signUp.mockResolvedValue({ data: { user, session: null }, error: null });
  mocks.supabase.auth.resend.mockResolvedValue({ error: null });
  mocks.supabase.auth.getUser.mockResolvedValue({ data: { user }, error: null });
  mocks.supabase.auth.updateUser.mockResolvedValue({ error: null });
  mocks.supabase.auth.signOut.mockResolvedValue({ error: null });
  mocks.supabase.rpc.mockResolvedValue({ error: null });
  mocks.supabase.from.mockReturnValue(mocks.query);
  mocks.query.select.mockReturnValue(mocks.query);
  mocks.query.eq.mockReturnValue(mocks.query);
  mocks.query.limit.mockResolvedValue({ data: [{ id: "membership-1" }], error: null });
});

describe("authentication actions", () => {
  const login = { email: user.email, password: "example-password" };

  it("does not enter a redirect loop when the signed-in user has no active membership", async () => {
    mocks.query.limit.mockResolvedValue({ data: [], error: null });

    const result = await authAction({}, form("login", login));

    expect(result.error).toMatch(/mitgliedschaft/i);
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(mocks.query.eq).toHaveBeenCalledWith("user_id", user.id);
    expect(mocks.query.eq).toHaveBeenCalledWith("active", true);
  });

  it("does not misreport a failed membership query as an absent membership", async () => {
    mocks.query.limit.mockResolvedValue({ data: null, error: { message: "offline" } });

    const result = await authAction({}, form("login", login));

    expect(result.error).toMatch(/arbeitsbereich.*(?:prüf|lad)/i);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("reports a thrown membership query as an unavailable workspace", async () => {
    mocks.query.limit.mockRejectedValue(new Error("provider-internal-details"));

    const result = await authAction({}, form("login", login));

    expect(result.error).toMatch(/arbeitsbereich.*(?:prüf|lad)/i);
    expect(result.error).not.toContain("provider-internal-details");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it.each([0, 503])("allows an existing active member to log in when bootstrap returns status %s", async (status) => {
    mocks.supabase.rpc.mockResolvedValue({ error: { message: "bootstrap failed" }, status });

    await expect(authAction({}, form("login", login))).rejects.toThrow("REDIRECT /dashboard");

    expect(mocks.query.eq).toHaveBeenCalledWith("user_id", user.id);
    expect(mocks.query.eq).toHaveBeenCalledWith("active", true);
    expect(mocks.createClient).toHaveBeenCalledWith({ cookieWrites: "required" });
  });

  it("still checks an existing membership when bootstrap throws", async () => {
    mocks.supabase.rpc.mockRejectedValue(new Error("network failure"));

    await expect(authAction({}, form("login", login))).rejects.toThrow("REDIRECT /dashboard");

    expect(mocks.query.eq).toHaveBeenCalledWith("user_id", user.id);
    expect(mocks.query.eq).toHaveBeenCalledWith("active", true);
  });

  it("reports an unavailable workspace when bootstrap throws and no membership is found", async () => {
    mocks.supabase.rpc.mockRejectedValue(new Error("network failure"));
    mocks.query.limit.mockResolvedValue({ data: [], error: null });

    const result = await authAction({}, form("login", login));

    expect(result.error).toMatch(/arbeitsbereich.*(?:prüf|lad)/i);
    expect(result.error).not.toMatch(/mitgliedschaft|network failure/i);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it.each([
    { status: 0, error: { code: "", message: "provider-internal-details" } },
    { status: 503, error: { code: "", message: "provider-internal-details" } },
    { status: 503, error: { code: "42501", message: "invitation required" } },
    { status: 403, error: { code: "42501", message: "permission denied for function bootstrap_workspace" } },
  ])("reports a bootstrap failure instead of a missing membership: $status / $error.message", async (bootstrap) => {
    mocks.supabase.rpc.mockResolvedValue(bootstrap);
    mocks.query.limit.mockResolvedValue({ data: [], error: null });

    const result = await authAction({}, form("login", login));

    expect(result.error).toMatch(/arbeitsbereich.*(?:prüf|lad)/i);
    expect(result.error).not.toMatch(/mitgliedschaft|provider-internal-details/i);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("reports an invitation requirement as a missing membership", async () => {
    mocks.supabase.rpc.mockResolvedValue({
      status: 403,
      error: { code: "42501", message: "invitation required" },
    });
    mocks.query.limit.mockResolvedValue({ data: [], error: null });

    const result = await authAction({}, form("login", login));

    expect(result.error).toMatch(/mitgliedschaft/i);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("rejects invalid credentials without attempting workspace setup", async () => {
    mocks.supabase.auth.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { message: "invalid" } });

    const result = await authAction({}, form("login", login));

    expect(result.error).toMatch(/anmeldung nicht möglich/i);
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it("reports an unreachable authentication service instead of blaming the credentials", async () => {
    mocks.supabase.auth.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: { name: "AuthRetryableFetchError", status: 0, message: "provider-internal-details" },
    });

    const result = await authAction({}, form("login", login));

    expect(result.error).toMatch(/anmeldedienst.*nicht verfügbar/i);
    expect(result.error).not.toContain("provider-internal-details");
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it("rejects a malformed login invitation before starting a session", async () => {
    const result = await authAction({}, form("login", { ...login, token: "../invalid" }));

    expect(result.error).toMatch(/einladung/i);
    expect(mocks.supabase.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("starts email confirmation in the same browser without provisioning early", async () => {
    const result = await authAction({}, form("register", {
      email: user.email,
      password: "example-password",
      displayName: "Example",
      organizationName: "Example GmbH",
    }));

    expect(result.message).toMatch(/gleichen browser/i);
    expect(mocks.supabase.auth.signUp).toHaveBeenCalledWith(expect.objectContaining({
      options: expect.objectContaining({ emailRedirectTo: "https://app.example.test/auth/callback" }),
    }));
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["register", { organizationName: "Example GmbH" }],
    ["registerInvitee", { token: "a".repeat(64) }],
  ])("does not claim %s was accepted when the provider returned no user", async (action, extra) => {
    mocks.supabase.auth.signUp.mockResolvedValue({ data: { user: null, session: null }, error: null });

    const result = await authAction({}, form(action, {
      email: user.email,
      password: "example-password",
      displayName: "Example",
      ...extra,
    }));

    expect(result.error).toBeTruthy();
    expect(result.message).toBeUndefined();
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("explains a password rejected by the auth provider without exposing its raw error", async () => {
    mocks.supabase.auth.signUp.mockResolvedValue({
      data: { user: null, session: null },
      error: { code: "weak_password", message: "provider-internal-details" },
    });

    const result = await authAction({}, form("register", {
      email: user.email,
      password: "example-password",
      displayName: "Example",
      organizationName: "Example GmbH",
    }));

    expect(result.error).toMatch(/passwort.*sicherheitsvorgaben/i);
    expect(result.error).not.toContain("provider-internal-details");
  });

  it("does not enter the app after automatic confirmation without an active membership", async () => {
    mocks.supabase.auth.signUp.mockResolvedValue({ data: { user, session: {} }, error: null });
    mocks.query.limit.mockResolvedValue({ data: [], error: null });

    const result = await authAction({}, form("register", {
      email: user.email,
      password: "example-password",
      displayName: "Example",
      organizationName: "Example GmbH",
    }));

    expect(result.error).toMatch(/mitgliedschaft/i);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("does not provision an unconfirmed user even if the provider returns a session", async () => {
    mocks.supabase.auth.signInWithPassword.mockResolvedValue({
      data: { user: { ...user, email_confirmed_at: null }, session: {} },
      error: null,
    });

    const result = await authAction({}, form("login", login));

    expect(result.error).toMatch(/e-mail-bestätigung/i);
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it("does not try to redeem an invitation for an unconfirmed login", async () => {
    mocks.supabase.auth.signInWithPassword.mockResolvedValue({
      data: { user: { ...user, email_confirmed_at: null }, session: {} },
      error: null,
    });

    const result = await authAction({}, form("login", { ...login, token: "a".repeat(64) }));

    expect(result.error).toMatch(/e-mail-bestätigung/i);
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("keeps the invitation in the confirmation redirect for an invitee", async () => {
    const invitation = "a".repeat(64);
    const result = await authAction({}, form("registerInvitee", {
      email: user.email,
      password: "example-password",
      displayName: "Example",
      token: invitation,
    }));

    expect(result.message).toMatch(/gleichen browser/i);
    expect(mocks.supabase.auth.signUp).toHaveBeenCalledWith(expect.objectContaining({
      options: expect.objectContaining({
        emailRedirectTo: `https://app.example.test/auth/callback?invitation=${invitation}`,
      }),
    }));
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
  });

  it("does not redeem an invitation for an unconfirmed invitee even if a session is returned", async () => {
    mocks.supabase.auth.signUp.mockResolvedValue({
      data: { user: { ...user, email_confirmed_at: null }, session: {} },
      error: null,
    });

    const result = await authAction({}, form("registerInvitee", {
      email: user.email,
      password: "example-password",
      displayName: "Example",
      token: "a".repeat(64),
    }));

    expect(result.error).toMatch(/e-mail-bestätigung/i);
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("requires a confirmed user before accepting an invitation directly", async () => {
    mocks.supabase.auth.getUser.mockResolvedValue({
      data: { user: { ...user, email_confirmed_at: null } },
      error: null,
    });

    const result = await authAction({}, form("acceptInvitation", { token: "a".repeat(64) }));

    expect(result.error).toMatch(/bestätig/i);
    expect(mocks.supabase.rpc).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("redeems an invitation before verifying the logged-in user's workspace", async () => {
    const invitation = "a".repeat(64);

    await expect(authAction({}, form("login", { ...login, token: invitation })))
      .rejects.toThrow("REDIRECT /dashboard");

    expect(mocks.supabase.rpc).toHaveBeenNthCalledWith(1, "accept_invitation", { p_token: invitation });
    expect(mocks.supabase.rpc).toHaveBeenNthCalledWith(2, "bootstrap_workspace");
  });

  it.each(["login", "acceptInvitation", "registerInvitee"])(
    "reports an unavailable invitation service during %s without claiming the invitation is invalid",
    async (action) => {
      mocks.supabase.auth.signUp.mockResolvedValue({ data: { user, session: {} }, error: null });
      mocks.supabase.rpc.mockResolvedValue({ error: { message: "provider-internal-details" }, status: 503 });

      const result = await authAction({}, form(action, {
        ...login,
        token: "a".repeat(64),
        displayName: "Example",
      }));

      expect(result.error).toMatch(/einladung.*(?:prüf|geprüft)/i);
      expect(result.error).not.toMatch(/ungültig|abgelaufen|provider-internal-details/i);
      expect(mocks.redirect).not.toHaveBeenCalled();
    },
  );

  it("reports a thrown invitation request as unavailable, not invalid", async () => {
    mocks.supabase.rpc.mockRejectedValue(new Error("provider-internal-details"));

    const result = await authAction({}, form("login", { ...login, token: "a".repeat(64) }));

    expect(result.error).toMatch(/einladung.*(?:prüf|geprüft)/i);
    expect(result.error).not.toMatch(/ungültig|abgelaufen|provider-internal-details/i);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("resends an invitation confirmation without disclosing whether the account exists", async () => {
    const invitation = "a".repeat(64);
    const data = form("resendConfirmation", { email: user.email, token: invitation });

    const success = await authAction({}, data);
    mocks.supabase.auth.resend.mockResolvedValueOnce({ error: { message: "already confirmed" } });
    const failure = await authAction({}, data);

    expect(mocks.supabase.auth.resend).toHaveBeenCalledWith({
      type: "signup",
      email: user.email,
      options: { emailRedirectTo: `https://app.example.test/auth/callback?invitation=${invitation}` },
    });
    expect(success.message).toMatch(/falls/i);
    expect(failure).toEqual(success);
  });

  it("does not report a resend as possible when the service cannot be reached", async () => {
    mocks.supabase.auth.resend.mockResolvedValue({
      error: { name: "AuthRetryableFetchError", status: 0, message: "provider-internal-details" },
    });

    const result = await authAction({}, form("resendConfirmation", { email: user.email }));

    expect(result.error).toMatch(/anmeldedienst.*nicht verfügbar/i);
    expect(result.error).not.toContain("provider-internal-details");
    expect(result.message).toBeUndefined();
  });

  it("rejects a malformed invitation token without sending a confirmation", async () => {
    const result = await authAction({}, form("resendConfirmation", { email: user.email, token: "../invalid" }));

    expect(result.error).toBeTruthy();
    expect(mocks.supabase.auth.resend).not.toHaveBeenCalled();
  });

  it("signs out only the current session on normal logout", async () => {
    await expect(signOut()).rejects.toThrow("REDIRECT /anmelden");
    expect(mocks.supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("does not redirect as if logout succeeded when the provider rejected it", async () => {
    mocks.supabase.auth.signOut.mockResolvedValue({ error: { message: "offline" } });

    await expect(signOut()).rejects.toThrow("Abmeldung fehlgeschlagen.");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("still invalidates all sessions after a password reset", async () => {
    await expect(authAction({}, form("updatePassword", { password: "example-password" })))
      .rejects.toThrow("REDIRECT /anmelden");

    expect(mocks.supabase.auth.signOut).toHaveBeenCalledWith({ scope: "global" });
  });
});
