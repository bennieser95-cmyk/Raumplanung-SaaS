import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage from "@/app/(auth)/anmelden/page";
import InvitationPage from "@/app/(auth)/einladung/[token]/page";
import { AuthForm } from "@/app/(auth)/auth-form";

const mocks = vi.hoisted(() => ({ authAction: vi.fn() }));
vi.mock("@/app/(auth)/actions", () => ({ authAction: mocks.authAction }));

async function renderLogin(error: string) {
  const page = LoginPage({ searchParams: Promise.resolve({ error }) });
  const content = page.props.children;
  render(await content.type(content.props));
}

describe("authentication feedback", () => {
  beforeEach(() => mocks.authAction.mockReset());

  it("explains an invalid or expired confirmation instead of silently showing login", async () => {
    await renderLogin("callback");

    expect(await screen.findByRole("alert")).toHaveTextContent(/link.*(?:ungültig|abgelaufen)/i);
    expect(screen.getByRole("link", { name: /bestätigung.*erneut/i })).toBeVisible();
  });

  it("does not reflect unknown callback query values", async () => {
    await renderLogin("untrusted-input");

    expect(await screen.findByRole("heading", { name: "Anmelden" })).toBeVisible();
    expect(screen.queryByText("untrusted-input")).not.toBeInTheDocument();
  });

  it("shows a missing membership after callback", async () => {
    await renderLogin("membership");
    expect(screen.getByRole("alert")).toHaveTextContent(/keine aktive mitgliedschaft/i);
  });

  it("explains an auth service outage without blaming the confirmation link", async () => {
    await renderLogin("unavailable");
    expect(screen.getByRole("alert")).toHaveTextContent(/anmeldedienst.*nicht verfügbar/i);
  });

  it("retains the invitation when offering a new confirmation", async () => {
    const token = "a".repeat(64);
    const page = InvitationPage({
      params: Promise.resolve({ token }),
      searchParams: Promise.resolve({ error: "callback" }),
    });
    const content = page.props.children;
    render(await content.type(content.props));

    expect(screen.getByRole("alert")).toHaveTextContent(/link.*(?:ungültig|abgelaufen)/i);
    fireEvent.click(screen.getByText("Bestätigungslink erneut anfordern"));
    const form = screen.getByRole("button", { name: "Bestätigungslink erneut senden" }).closest("form");
    expect(form?.querySelector('input[name="token"]')).toHaveValue(token);
  });

  it("reports an unavailable invitation service without calling the link invalid", async () => {
    const token = "a".repeat(64);
    const page = InvitationPage({
      params: Promise.resolve({ token }),
      searchParams: Promise.resolve({ error: "invitation-unavailable" }),
    });
    const content = page.props.children;
    render(await content.type(content.props));

    expect(screen.getByRole("alert")).toHaveTextContent(/einladung.*(?:prüf|geprüft)/i);
    expect(screen.getByRole("alert")).not.toHaveTextContent(/ungültig|abgelaufen/i);
  });

  it("offers a confirmation resend that needs no password", () => {
    render(<AuthForm mode="resendConfirmation" />);

    expect(screen.getByLabelText("E-Mail")).toBeRequired();
    expect(screen.queryByLabelText("Passwort")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /bestätigungslink erneut senden/i })).toBeVisible();
  });

  it("keeps the email address after a rejected login", async () => {
    mocks.authAction.mockResolvedValue({ error: "Anmeldung nicht möglich." });
    render(<AuthForm mode="login" />);
    const email = screen.getByLabelText("E-Mail");
    fireEvent.change(email, { target: { value: "person@example.test" } });
    fireEvent.change(screen.getByLabelText("Passwort"), { target: { value: "example-password" } });
    fireEvent.submit(email.closest("form")!);

    expect(await screen.findByRole("alert")).toHaveTextContent("Anmeldung nicht möglich.");
    expect(email).toHaveValue("person@example.test");
    expect(screen.getByLabelText("Passwort")).toHaveValue("");
  });

  it("keeps the name, company and email after rejected registration", async () => {
    mocks.authAction.mockResolvedValue({ error: "Passwort abgelehnt." });
    render(<AuthForm mode="register" />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Example" } });
    fireEvent.change(screen.getByLabelText("Firmenname"), { target: { value: "Example GmbH" } });
    fireEvent.change(screen.getByLabelText("E-Mail"), { target: { value: "person@example.test" } });
    fireEvent.change(screen.getByLabelText("Passwort"), { target: { value: "example-password" } });
    fireEvent.submit(screen.getByLabelText("E-Mail").closest("form")!);

    expect(await screen.findByRole("alert")).toHaveTextContent("Passwort abgelehnt.");
    expect(screen.getByLabelText("Name")).toHaveValue("Example");
    expect(screen.getByLabelText("Firmenname")).toHaveValue("Example GmbH");
    expect(screen.getByLabelText("E-Mail")).toHaveValue("person@example.test");
    expect(screen.getByLabelText("Passwort")).toHaveValue("");
  });
});
