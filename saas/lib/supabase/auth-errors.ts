import "server-only";

export const authUnavailableMessage = "Der Anmeldedienst ist derzeit nicht verfügbar. Bitte versuche es später erneut.";

export function isRetryableAuthError(error: { name?: string } | null) {
  return error?.name === "AuthRetryableFetchError";
}

export class AuthServiceUnavailableError extends Error {
  constructor() {
    super(authUnavailableMessage);
    this.name = "AuthServiceUnavailableError";
  }
}
