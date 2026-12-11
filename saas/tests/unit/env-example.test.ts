// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe(".env.example", () => {
  const lines = readFileSync(new URL("../../.env.example", import.meta.url), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.trimStart().startsWith("#"));

  it("enthält ausschließlich leere Variablenzuweisungen", () => {
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toMatch(/^[A-Z][A-Z0-9_]*=$/);
  });

  it("enthält die benötigten Supabase- und Datenbankvariablen", () => {
    expect(lines).toEqual(expect.arrayContaining([
      "NEXT_PUBLIC_APP_URL=",
      "NEXT_PUBLIC_SUPABASE_URL=",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=",
      "SUPABASE_SECRET_KEY=",
      "DATABASE_URL=",
      "DIRECT_URL=",
    ]));
  });
});
