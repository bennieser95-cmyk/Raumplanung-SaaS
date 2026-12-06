export const invitationUnavailableMessage = "Die Einladung konnte derzeit nicht zuverlässig geprüft werden. Prüfe deinen Arbeitsbereich oder versuche es später erneut.";

export function authFeedback(error: string | string[] | undefined): string | undefined {
  if (error === "callback") return "Der Link ist ungültig, abgelaufen oder wurde in einem anderen Browser geöffnet. Fordere gegebenenfalls einen neuen Link an oder melde dich nach der Bestätigung an.";
  if (error === "unavailable") return "Der Anmeldedienst ist derzeit nicht verfügbar. Versuche es später erneut und fordere gegebenenfalls einen neuen Bestätigungs- oder Passwortlink an.";
  if (error === "membership") return "Keine aktive Mitgliedschaft oder Arbeitsbereich noch nicht verfügbar. Öffne deine Einladung oder kontaktiere deinen Administrator.";
  if (error === "workspace") return "Arbeitsbereich konnte nicht geprüft werden. Bitte versuche es erneut.";
  if (error === "invitation") return "Einladung konnte nicht angenommen werden. Sie ist möglicherweise ungültig, abgelaufen oder für eine andere E-Mail-Adresse bestimmt.";
  if (error === "invitation-unavailable") return invitationUnavailableMessage;
  return undefined;
}
