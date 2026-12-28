import type { z } from 'zod';
import { ClientConfigSchema, ServerConfigSchema, type ClientConfig, type ServerConfig } from './schema.js';

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
  constructor(readonly problems: readonly string[]) {
    super(`invalid configuration:\n  - ${problems.join('\n  - ')}`);
  }
}

type Env = Readonly<Record<string, string | undefined>>;

function load<S extends z.ZodType>(schema: S, env: Env): z.infer<S> {
  // Empty strings count as unset, so `RDI_PORT=` in a .env file means "use the default".
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ''));
  const parsed = schema.safeParse(cleaned);
  if (parsed.success) return parsed.data;
  // Messages name the variable and the rule, never the value.
  throw new ConfigError(parsed.error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message)));
}

/** Validate server settings from the environment. Throws ConfigError on the first run, not at first use. */
export function loadServerConfig(env: Env = process.env): ServerConfig {
  return load(ServerConfigSchema, env);
}

export function loadClientConfig(env: Env = process.env): ClientConfig {
  return load(ClientConfigSchema, env);
}
