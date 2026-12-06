---
name: defensive-appsec-triage
description: Assess the applicability of 20 defensive web-app security checks from source/config, report every result before proposing fixes, and apply only one user-approved fix at a time.
---

# Defensive application-security triage

## Purpose and boundaries

Use when asked to assess the 20 checks below against an application repository. This is a defensive, source/config-based review. Do not attack a third-party target, run exploit payloads, or infer configuration on a host/CDN/provider from application source alone.

Report **all 20 checks first**. For each, cite the relevant code/config evidence or say what evidence is missing. Classify as **applies**, **does not apply in inspected scope**, or **unknown / external configuration needed**. Do not call something absent merely because a quick search found no match; inspect the relevant entry points, dependencies, and deployment configuration. Then propose the specific fix for each applicable finding. Make no changes until the user approves a particular fix. After approval, implement only that one fix, run the smallest relevant project check, report the result, and wait for approval before doing another.

Do not install packages/tooling, rotate/change keys, access production, or alter host/CDN/provider settings without asking first. For provider-owned settings, name the exact control to verify and leave the action to the user unless they explicitly authorize it.

## Assessment workflow

1. Inspect manifests, application entry points, auth/session flows, middleware, API schemas/routes, database migrations/policies, and deployment/proxy configuration. Avoid printing secrets or entire environment files.
2. Search each check's relevant code paths and trace how user-controlled input and trust decisions flow. Gather evidence, not just keyword hits.
3. For each item, state: status, evidence/file locations, concise reasoning, limitations, and (if applicable) a minimal remediation proposal.
4. Keep host-managed facts separate from repository evidence. Say “unknown” for a CDN rule, network proxy, production version, SSO provider setup, or TLS termination arrangement not verifiable from checked-in material.
5. Present all 20 results and proposed fixes before editing. Do not quietly fix findings during assessment.
6. On explicit approval, implement only the approved item. Run the smallest relevant existing test/lint/type/build command. Report changed files and exact check results. Stop before the next fix until separately approved.

## The 20 checks

1. **HTTP/2 Rapid Reset (CVE-2023-44487):** Determine whether the project itself runs an HTTP/2 server, reverse proxy, or ingress component and whether its exact version is pinned/current. If the TLS/HTTP2 endpoint is provider-managed, mark the patch state unknown and identify the specific provider control/status page the owner should check.
2. **bcrypt 72-byte input limit:** Find bcrypt use and inspect the exact byte string passed to it. It applies if material beyond the password (for example username, ID, or prepended pepper) is concatenated, or if passwords longer than 72 bytes are silently truncated. Recommend password-only input and a documented UTF-8 byte limit or migration-safe alternative.
3. **SAML signature bypass (CVE-2024-45409):** Check whether SAML sign-in is implemented and identify actual `ruby-saml`, `omniauth-saml`, or other SAML library versions from manifests/lockfiles. If not used in inspected auth flows, report not applicable. If host-provided, mark unknown and name the host package/version to verify.
4. **nOAuth / Microsoft account linking:** If Microsoft login exists, trace account lookup/linking fields. Stable `oid` plus `tid` or `sub` should determine identity; email alone or unverified-email merging is unsafe. Check verification and tenant boundaries.
5. **GraphQL alias batching:** First establish whether GraphQL is exposed. Inspect login, MFA, code, and coupon mutations and request/operation limits. Report whether one operation can repeat sensitive attempts and whether per-operation and per-account throttles exist.
6. **TOTP replay (RFC 6238 §5.2):** If the application verifies TOTP itself, check whether a successfully accepted time step is recorded per user and rejected on replay. If an identity provider handles it, report its configuration as external/unknown unless repository evidence proves it.
7. **ReDoS:** Identify regexes applied to user-controlled input and assess nested or overlapping repetition and input bounds. Recommend a safe expression/plain string operation plus an input-length cap where warranted. Do not run availability-impacting payload tests.
8. **JWT algorithm confusion:** Find JWT verification calls and confirm allowed algorithms are pinned in verifier configuration, not taken from the token header. Also inspect issuer/audience/key expectations when the code path makes them relevant.
9. **HTTP request smuggling:** Determine whether the repository operates a proxy/load balancer or parses raw HTTP. Inspect rejection of ambiguous `Content-Length`/`Transfer-Encoding` and protocol handling. If infrastructure is provider-managed, state the exact ingress/proxy setting or vendor behavior the owner must verify.
10. **Web cache poisoning:** Establish which responses are cached and inspect whether response content/redirects depend on `X-Forwarded-Host` or other unkeyed headers. If cache-key/CDN behavior is external, mark it unknown and identify the cache rule/key and origin-header policy to check.
11. **Spoofed `X-Forwarded-For`:** If client IP is used for rate limits/security decisions, inspect trusted-proxy configuration and whether it is pinned to actual proxy addresses/count rather than trusting every hop. Also check per-account limiting. Provider load-balancer settings may need owner verification.
12. **Postgres views bypassing RLS:** If PostgreSQL RLS/Supabase is used, enumerate views in exposed schemas and inspect owner/security-invoker semantics. On supported PostgreSQL, recommend `security_invoker = true` for exposed views or moving them outside exposed schemas. Do not infer database state from app code alone.
13. **`Math.random()` security tokens:** Find tokens, codes, reset links, session identifiers, or security-relevant IDs and trace their source. Require cryptographic randomness (`crypto.getRandomValues`, Node `crypto.randomBytes`, or equivalent) when unpredictability is security-sensitive.
14. **Timing attacks:** Find secret comparisons (API keys, webhook signatures, tokens) and ensure a constant-time comparison function is used with safe length handling. Do not classify ordinary non-secret equality comparisons as a vulnerability.
15. **CBC padding oracle:** Search for application-managed CBC encryption/decryption of cookies or tokens. If present, propose authenticated encryption (such as AES-GCM) or framework-provided authenticated sessions, and a uniform externally observable decryption failure. If encryption is provider/framework-managed, identify the unresolved owner setting.
16. **Server-side prototype pollution:** In Node.js, trace merges/assignments from request-controlled objects into ordinary objects and inspect schema validation and key filtering for `__proto__`, `constructor`, and `prototype`. Recommend schema validation and safe data structures such as `Map` for user-keyed collections where appropriate.
17. **Server-side template injection:** Trace whether user input is inserted as template source versus passed as escaped data. Review dynamic template compilation, not merely normal variable interpolation. Recommend static templates and data-only rendering.
18. **XXE:** Determine whether the app parses attacker-supplied XML, including SVG, office files, RSS, or SAML. Inspect parser flags for external entities, DTDs, and XInclude; if parsing is delegated to a service, mark that boundary external.
19. **Cross-site WebSocket hijacking:** If WebSockets use cookie sessions, inspect handshake `Origin` allowlisting and CSRF protections. If WebSockets are absent or use a non-cookie auth model, explain the observed scope and remaining configuration uncertainty.
20. **Unicode username normalization:** If usernames/emails accept Unicode, inspect one-time normalization at signup, storage, lookup/comparison, and rejection of values that change under a second normalization. If identifiers are constrained to ASCII, cite the validation that enforces it.

## Report format

Use a numbered table with all 20 rows:

| # / check | Status | Evidence and reasoning | Proposed fix or external setting |
|---|---|---|---|

Use “not found in inspected scope” only when supported by a meaningful search of the relevant code/config. Use “unknown” when evidence depends on runtime/provider configuration. After the table, summarize the highest-impact applicable findings and list the approved-fix workflow; do not modify anything during this initial report.

## Common errors

- Do not treat a dependency name alone as proof that the vulnerable feature is reachable or fixed.
- Do not report “not applicable” when the necessary infrastructure configuration was not inspected.
- Do not claim a code patch changes a host/CDN/provider setting.
- Do not batch fixes or proceed from one approved change to another without separate approval.
- Do not run exploit/DoS payloads, install tools, change keys, or contact production as part of this source review.

## Source

- Source: user-provided prompt, “Promts für Skills” and the 20 defensive checks in this conversation.
- No external repository or license was supplied for this prompt. Apply repository licensing rules to any implementation changes made later.
