import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <main className="auth-shell min-h-screen px-4 py-1">{children}</main>;
}
