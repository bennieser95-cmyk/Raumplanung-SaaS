// @vitest-environment node
import { createHash, webcrypto } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ cookies: vi.fn(), redirect: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

import { createClient } from "@/lib/supabase/server";
import { getWorkspaceSession } from "@/lib/supabase/session";
import { authAction } from "@/app/(auth)/actions";
import { GET } from "@/app/auth/callback/route";

const user = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "person@example.test",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

type CookieOptions = { maxAge?: number; httpOnly?: boolean; secure?: boolean; sameSite?: string };
const jar = new Map<string, { value: string; options: CookieOptions }>();
const store = {
  getAll: () => Array.from(jar, ([name, cookie]) => ({ name, value: cookie.value })),
  set: (name: string, value: string, options: CookieOptions) => {
    if (options.maxAge === 0) jar.delete(name);
    else jar.set(name, { value, options });
  },
};
let challenge = "";
let exchangeCount = 0;
let logoutScope = "";
let bootstrapCount = 0;
let membershipQuery = "";
let signupCount = 0;
let resendRedirect = "";
let acceptedInvitation = "";
let signupWithoutUser = false;
let authServiceUnavailable = false;
let passwordUpdate = "";
let invitationOutage: number | null = null;
let bootstrapFailure: "network" | "unavailable" | "invitation" | null = null;
let membershipExists = true;

function sessionResponse() {
  return Response.json({
    access_token: "mock-access-token",
    refresh_token: "mock-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    user,
  });
}

beforeEach(() => {
  jar.clear();
  challenge = "";
  exchangeCount = 0;
  logoutScope = "";
  bootstrapCount = 0;
  membershipQuery = "";
  signupCount = 0;
  resendRedirect = "";
  acceptedInvitation = "";
  signupWithoutUser = false;
  authServiceUnavailable = false;
  passwordUpdate = "";
  invitationOutage = null;
  bootstrapFailure = null;
  membershipExists = true;
  mocks.cookies.mockReset().mockResolvedValue(store);
  mocks.redirect.mockReset().mockImplementation((destination: string) => {
    throw new Error(`REDIRECT ${destination}`);
  });
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "example-publishable-key");
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (authServiceUnavailable && url.pathname.startsWith("/auth/v1/")) {
      return Response.json({ msg: "provider-internal-details" }, { status: 503 });
    }
    if (url.pathname === "/auth/v1/signup") {
      signupCount += 1;
      const body = JSON.parse(String(init?.body)) as { code_challenge: string; code_challenge_method: string };
      expect(body.code_challenge_method).toBe("s256");
      challenge = body.code_challenge;
      if (signupWithoutUser) return Response.json({});
      return Response.json({ ...user, email_confirmed_at: null });
    }
    if (url.pathname === "/auth/v1/resend") {
      const body = JSON.parse(String(init?.body)) as { code_challenge: string; code_challenge_method: string };
      expect(body.code_challenge_method).toBe("s256");
      challenge = body.code_challenge;
      resendRedirect = url.searchParams.get("redirect_to") ?? "";
      return Response.json({});
    }
    if (url.pathname === "/auth/v1/recover") {
      const body = JSON.parse(String(init?.body)) as { code_challenge: string; code_challenge_method: string };
      expect(body.code_challenge_method).toBe("s256");
      challenge = body.code_challenge;
      return Response.json({});
    }
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
      exchangeCount += 1;
      const body = JSON.parse(String(init?.body)) as { auth_code: string; code_verifier: string };
      expect(body.auth_code).toBe("example-code");
      expect(createHash("sha256").update(body.code_verifier).digest("base64url")).toBe(challenge);
      return sessionResponse();
    }
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      const body = JSON.parse(String(init?.body)) as { password: string };
      if (body.password !== "example-password") {
        return Response.json({ error_code: "invalid_credentials", msg: "Invalid login credentials" }, { status: 400 });
      }
      return sessionResponse();
    }
    if (url.pathname === "/auth/v1/user") {
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { password: string };
        passwordUpdate = body.password;
      }
      return Response.json(user);
    }
    if (url.pathname === "/rest/v1/rpc/bootstrap_workspace") {
      bootstrapCount += 1;
      if (bootstrapFailure === "network") throw new Error("provider-internal-details");
      if (bootstrapFailure === "unavailable") {
        return Response.json({ message: "provider-internal-details" }, { status: 503 });
      }
      if (bootstrapFailure === "invitation") {
        return Response.json({ code: "42501", message: "invitation required" }, { status: 403 });
      }
      return Response.json("00000000-0000-4000-8000-000000000002");
    }
    if (url.pathname === "/rest/v1/rpc/accept_invitation") {
      if (invitationOutage === 0) throw new Error("provider-internal-details");
      if (invitationOutage !== null) {
        return Response.json({ message: "provider-internal-details" }, { status: invitationOutage });
      }
      const body = JSON.parse(String(init?.body)) as { p_token: string };
      acceptedInvitation = body.p_token;
      return Response.json("00000000-0000-4000-8000-000000000002");
    }
    if (url.pathname === "/rest/v1/memberships") {
      membershipQuery = url.search;
      return Response.json(membershipExists ? [{
        id: "00000000-0000-4000-8000-000000000003",
        org_id: "00000000-0000-4000-8000-000000000002",
        user_id: user.id,
        role: "employee",
        active: true,
      }] : []);
    }
    if (url.pathname === "/auth/v1/logout") {
      logoutScope = url.searchParams.get("scope") ?? "";
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected mocked endpoint: ${url.pathname}`);
  });
});

afterEach(() => vi.unstubAllGlobals());

async function initiateSignup() {
  const client = await createClient({ cookieWrites: "required" });
  return client.auth.signUp({
    email: user.email,
    password: "example-password",
    options: { emailRedirectTo: "https://app.example.test/auth/callback" },
  });
}

function registrationForm() {
  const form = new FormData();
  form.set("action", "register");
  form.set("email", user.email);
  form.set("password", "example-password");
  form.set("displayName", "Example");
  form.set("organizationName", "Example GmbH");
  return form;
}

describe("real Supabase SSR SDK with mocked HTTP", () => {
  it("stores the PKCE verifier, exchanges it in the same browser, and persists and clears the session", async () => {
    const signup = await initiateSignup();
    expect(signup.error).toBeNull();
    expect(signup.data.session).toBeNull();
    expect([...jar.keys()].some((name) => name.includes("code-verifier"))).toBe(true);

    const callbackClient = await createClient({ cookieWrites: "required" });
    const exchange = await callbackClient.auth.exchangeCodeForSession("example-code");
    expect(exchange.error).toBeNull();
    expect(exchangeCount).toBe(1);
    expect([...jar.values()].some(({ options }) => options.httpOnly && options.secure && options.sameSite === "lax")).toBe(true);

    const nextRequestClient = await createClient({ cookieWrites: "required" });
    const currentUser = await nextRequestClient.auth.getUser();
    expect(currentUser.data.user?.id).toBe(user.id);
    expect(currentUser.error).toBeNull();
    expect((await nextRequestClient.auth.signOut({ scope: "local" })).error).toBeNull();
    expect(logoutScope).toBe("local");

    const signedOutClient = await createClient();
    expect((await signedOutClient.auth.getUser()).data.user).toBeNull();
  });

  it("cannot exchange a confirmation on another browser without its PKCE verifier", async () => {
    expect((await initiateSignup()).error).toBeNull();
    jar.clear();

    const otherBrowser = await createClient({ cookieWrites: "required" });
    const result = await otherBrowser.auth.exchangeCodeForSession("example-code");

    expect(result.error?.name).toBe("AuthPKCECodeVerifierMissingError");
    expect(exchangeCount).toBe(0);
  });

  it("runs registration and callback through the real SDK with a simulated provider", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");

    const result = await authAction({}, registrationForm());
    expect(result.message).toMatch(/gleichen browser/i);
    expect(bootstrapCount).toBe(0);

    const response = await GET(new NextRequest("https://app.example.test/auth/callback?code=example-code"));
    expect(response.headers.get("location")).toBe("https://app.example.test/dashboard");
    expect(bootstrapCount).toBe(1);
    const query = new URLSearchParams(membershipQuery);
    expect(query.get("user_id")).toBe(`eq.${user.id}`);
    expect(query.get("active")).toBe("eq.true");
    expect((await (await createClient()).auth.getUser()).data.user?.id).toBe(user.id);
  });

  it("runs password login and the protected session check with the real SSR SDK", async () => {
    const form = new FormData();
    form.set("action", "login");
    form.set("email", user.email);
    form.set("password", "example-password");

    await expect(authAction({}, form)).rejects.toThrow("REDIRECT /dashboard");
    const session = await getWorkspaceSession();

    expect(session?.user.id).toBe(user.id);
    expect(session?.membership.role).toBe("employee");
    expect(bootstrapCount).toBe(1);
  });

  it.each(["network", "unavailable"] as const)(
    "reports a %s bootstrap failure when the membership query succeeds empty",
    async (failure) => {
      bootstrapFailure = failure;
      membershipExists = false;
      const form = registrationForm();
      form.set("action", "login");

      const result = await authAction({}, form);

      expect(result.error).toMatch(/arbeitsbereich.*(?:prüf|lad)/i);
      expect(result.error).not.toMatch(/mitgliedschaft|provider-internal-details/i);
      expect(mocks.redirect).not.toHaveBeenCalled();
      const query = new URLSearchParams(membershipQuery);
      expect(query.get("user_id")).toBe(`eq.${user.id}`);
      expect(query.get("active")).toBe("eq.true");
    },
  );

  it("allows an existing active member through a real SDK bootstrap failure", async () => {
    bootstrapFailure = "unavailable";
    const form = registrationForm();
    form.set("action", "login");

    await expect(authAction({}, form)).rejects.toThrow("REDIRECT /dashboard");
  });

  it("keeps the expected invitation-required result as a missing membership", async () => {
    bootstrapFailure = "invitation";
    membershipExists = false;
    const form = registrationForm();
    form.set("action", "login");

    const result = await authAction({}, form);

    expect(result.error).toMatch(/mitgliedschaft/i);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("does not create a session or bootstrap a workspace for invalid credentials", async () => {
    const form = new FormData();
    form.set("action", "login");
    form.set("email", user.email);
    form.set("password", "wrong-password");

    const result = await authAction({}, form);

    expect(result.error).toMatch(/anmeldung nicht möglich/i);
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(bootstrapCount).toBe(0);
    expect((await (await createClient()).auth.getUser()).data.user).toBeNull();
  });

  it.each(["login", "register", "registerInvitee", "resendConfirmation"])(
    "reports a provider outage during %s without exposing provider details",
    async (action) => {
      authServiceUnavailable = true;
      vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
      const form = registrationForm();
      form.set("action", action);
      if (action === "registerInvitee") form.set("token", "a".repeat(64));

      const result = await authAction({}, form);

      expect(result.error).toMatch(/anmeldedienst.*nicht verfügbar/i);
      expect(result.error).not.toContain("provider-internal-details");
      expect(result.message).toBeUndefined();
      expect(bootstrapCount).toBe(0);
      expect(mocks.redirect).not.toHaveBeenCalled();
    },
  );

  it("does not mistake an auth outage for a signed-out workspace session", async () => {
    const form = registrationForm();
    form.set("action", "login");
    await expect(authAction({}, form)).rejects.toThrow("REDIRECT /dashboard");
    authServiceUnavailable = true;

    await expect(getWorkspaceSession()).rejects.toThrow(/anmeldedienst.*nicht verfügbar/i);
    expect([...jar.keys()].some((name) => name.includes("auth-token"))).toBe(true);
  });

  it.each(["reset", "acceptInvitation", "updatePassword"])(
    "does not mistake an auth outage during %s for an invalid account or link",
    async (action) => {
      vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
      if (action !== "reset") {
        const login = registrationForm();
        login.set("action", "login");
        await expect(authAction({}, login)).rejects.toThrow("REDIRECT /dashboard");
      }
      authServiceUnavailable = true;
      const form = registrationForm();
      form.set("action", action);
      form.set("token", "a".repeat(64));

      const result = await authAction({}, form);

      expect(result.error).toMatch(/anmeldedienst.*nicht verfügbar/i);
      expect(result.error).not.toContain("provider-internal-details");
      expect(result.message).toBeUndefined();
    },
  );

  it("reports a callback outage without losing the invitation", async () => {
    const invitation = "a".repeat(64);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
    const form = registrationForm();
    form.set("action", "registerInvitee");
    form.set("token", invitation);
    expect((await authAction({}, form)).message).toBeTruthy();
    authServiceUnavailable = true;

    const response = await GET(new NextRequest(`https://app.example.test/auth/callback?code=example-code&invitation=${invitation}`));

    expect(response.headers.get("location")).toBe(`https://app.example.test/einladung/${invitation}?error=unavailable`);
    expect(acceptedInvitation).toBe("");
    expect(bootstrapCount).toBe(0);
  });

  it.each([0, 503])("does not label an invitation invalid when its service returns %s", async (status) => {
    invitationOutage = status;
    const form = registrationForm();
    form.set("action", "login");
    form.set("token", "a".repeat(64));

    const result = await authAction({}, form);

    expect(result.error).toMatch(/einladung.*(?:prüf|geprüft)/i);
    expect(result.error).not.toMatch(/ungültig|abgelaufen|provider-internal-details/i);
    expect(acceptedInvitation).toBe("");
    expect(bootstrapCount).toBe(0);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("preserves the invitation when its service is unavailable after confirmation", async () => {
    const invitation = "a".repeat(64);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
    const form = registrationForm();
    form.set("action", "registerInvitee");
    form.set("token", invitation);
    expect((await authAction({}, form)).message).toBeTruthy();
    invitationOutage = 503;

    const response = await GET(new NextRequest(`https://app.example.test/auth/callback?code=example-code&invitation=${invitation}`));

    expect(response.headers.get("location")).toBe(`https://app.example.test/einladung/${invitation}?error=invitation-unavailable`);
    expect(acceptedInvitation).toBe("");
    expect(bootstrapCount).toBe(0);
  });

  it("does not claim a malformed provider signup response was accepted", async () => {
    signupWithoutUser = true;
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");

    const result = await authAction({}, registrationForm());

    expect(signupCount).toBe(1);
    expect(result.error).toBeTruthy();
    expect(result.message).toBeUndefined();
    expect(bootstrapCount).toBe(0);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("uses the PKCE verifier to identify a real password recovery", async () => {
    const form = new FormData();
    form.set("action", "reset");
    form.set("email", user.email);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");

    expect((await authAction({}, form)).message).toMatch(/gleichen browser/i);
    const response = await GET(new NextRequest("https://app.example.test/auth/callback?code=example-code&flow=recovery"));

    expect(response.headers.get("location")).toBe("https://app.example.test/passwort-zuruecksetzen");
    expect(bootstrapCount).toBe(0);
  });

  it("updates the password, signs out globally, and rejects a reused recovery callback", async () => {
    const form = new FormData();
    form.set("action", "reset");
    form.set("email", user.email);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
    expect((await authAction({}, form)).message).toBeTruthy();
    expect((await GET(new NextRequest("https://app.example.test/auth/callback?code=example-code"))).headers.get("location"))
      .toBe("https://app.example.test/passwort-zuruecksetzen");

    form.set("action", "updatePassword");
    form.set("password", "new-example-password");
    await expect(authAction({}, form)).rejects.toThrow("REDIRECT /anmelden");

    expect(passwordUpdate).toBe("new-example-password");
    expect(logoutScope).toBe("global");
    expect((await (await createClient()).auth.getUser()).data.user).toBeNull();
    const reused = await GET(new NextRequest("https://app.example.test/auth/callback?code=example-code"));
    expect(reused.headers.get("location")).toBe("https://app.example.test/anmelden?error=callback");
    expect(exchangeCount).toBe(1);
    expect(bootstrapCount).toBe(0);
  });

  it("does not treat a registration verifier as recovery because of a query parameter", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
    expect((await authAction({}, registrationForm())).message).toBeTruthy();

    const response = await GET(new NextRequest("https://app.example.test/auth/callback?code=example-code&flow=recovery"));

    expect(response.headers.get("location")).toBe("https://app.example.test/dashboard");
    expect(bootstrapCount).toBe(1);
  });

  it("does not claim login succeeded when the session cookie cannot be written", async () => {
    mocks.cookies.mockResolvedValue({
      getAll: () => [],
      set: () => { throw new Error("cookie write failed"); },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const form = new FormData();
    form.set("action", "login");
    form.set("email", user.email);
    form.set("password", "example-password");

    const result = await authAction({}, form);

    expect(result.error).toBeTruthy();
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(bootstrapCount).toBe(0);
  });

  it("does not claim confirmation succeeded when the session cookie cannot be written", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");
    expect((await authAction({}, registrationForm())).message).toBeTruthy();
    mocks.cookies.mockResolvedValue({
      getAll: store.getAll,
      set: () => { throw new Error("cookie write failed"); },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await GET(new NextRequest("https://app.example.test/auth/callback?code=example-code"));

    expect(response.headers.get("location")).toBe("https://app.example.test/anmelden?error=callback");
    expect(bootstrapCount).toBe(0);
  });

  it("resends and confirms an invitation through the real SSR SDK", async () => {
    const token = "a".repeat(64);
    const form = new FormData();
    form.set("action", "resendConfirmation");
    form.set("email", user.email);
    form.set("token", token);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");

    expect((await authAction({}, form)).message).toMatch(/falls/i);
    expect(resendRedirect).toBe(`https://app.example.test/auth/callback?invitation=${token}`);
    const response = await GET(new NextRequest(`https://app.example.test/auth/callback?code=example-code&invitation=${token}`));

    expect(response.headers.get("location")).toBe("https://app.example.test/dashboard");
    expect(acceptedInvitation).toBe(token);
    expect(bootstrapCount).toBe(0);
  });

  it("does not claim registration succeeded when the PKCE cookie cannot be written", async () => {
    mocks.cookies.mockResolvedValue({
      getAll: () => [],
      set: () => { throw new Error("cookie write failed"); },
    });
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.test");

    const result = await authAction({}, registrationForm());

    expect(result.error).toBeTruthy();
    expect(result.message).toBeUndefined();
    expect(signupCount).toBe(0);
  });
});
