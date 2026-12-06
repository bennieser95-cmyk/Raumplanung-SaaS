import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AuthForm } from "../../auth-form";
import { authFeedback } from "../../feedback";

type InvitationProps = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string | string[] }>;
};

async function Invitation({ params, searchParams }: InvitationProps) {
  const { token } = await params;
  if (!/^[a-f0-9]{64}$/.test(token)) notFound();
  const feedback = authFeedback((await searchParams).error);
  return <>
    {feedback && <p role="alert" className="mx-auto mt-8 max-w-md text-red-700">{feedback}</p>}
    <AuthForm mode="acceptInvitation" token={token} />
    <AuthForm mode="login" token={token} />
    <AuthForm mode="registerInvitee" token={token} />
    <details className="mx-auto max-w-md">
      <summary className="cursor-pointer">Bestätigungslink erneut anfordern</summary>
      <AuthForm mode="resendConfirmation" token={token} />
    </details>
  </>;
}
export default function InvitationPage(props: InvitationProps) {
  return <Suspense fallback={<p>Einladung wird geladen …</p>}><Invitation {...props} /></Suspense>;
}
