import { Suspense } from "react";
import { AuthForm } from "../auth-form";
import { authFeedback } from "../feedback";

type LoginProps = { searchParams: Promise<{ error?: string | string[] }> };

async function Login({ searchParams }: LoginProps) {
  const { error } = await searchParams;
  return <AuthForm mode="login" initialError={authFeedback(error)} />;
}

export default function LoginPage(props: LoginProps) {
  return <Suspense fallback={<p aria-busy="true">Anmeldung wird geladen …</p>}><Login {...props} /></Suspense>;
}
