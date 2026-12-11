export type ReadinessStatus = "ok" | "eingeschränkt" | "ausgefallen";

export type ReadinessComponents = {
  configuration: boolean;
  database: boolean;
  auth: boolean;
  storage: boolean;
};

export type ReadinessProbe = (signal: AbortSignal) => Promise<boolean>;

export type ReadinessProbes = {
  database: ReadinessProbe;
  auth: ReadinessProbe;
  storage: ReadinessProbe;
};

export function readinessStatus(components: ReadinessComponents): ReadinessStatus {
  if (!components.configuration || !components.database) return "ausgefallen";
  if (!components.auth || !components.storage) return "eingeschränkt";
  return "ok";
}

async function runProbe(probe: ReadinessProbe, timeoutMs: number): Promise<boolean> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      Promise.resolve().then(() => probe(controller.signal)),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          controller.abort();
          reject(new Error("Readiness probe timed out."));
        }, timeoutMs);
      }),
    ]) === true;
  } catch {
    return false;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export async function evaluateReadiness(
  configuration: boolean,
  probes: ReadinessProbes,
  timeoutMs = 1_000,
) {
  const [database, auth, storage] = configuration
    ? await Promise.all([
        runProbe(probes.database, timeoutMs),
        runProbe(probes.auth, timeoutMs),
        runProbe(probes.storage, timeoutMs),
      ])
    : [false, false, false];
  const components = { configuration, database, auth, storage };

  return { status: readinessStatus(components), components };
}
