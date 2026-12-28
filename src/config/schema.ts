import { z } from 'zod';
import { MIN_SECRET_LENGTH } from '../core/signing.js';

const port = z.coerce.number().int().min(1).max(65535);
const positiveInt = z.coerce.number().int().positive();

/**
 * Settings for the HTTP intake server (`rdi serve`) and the signed client (`rdi send`).
 * The secret has no default: a missing or short secret stops the process at startup.
 * Non-secret settings have documented defaults (see .env.example).
 */
export const ServerConfigSchema = z.object({
  RDI_WEBHOOK_SECRET: z
    .string({ error: 'RDI_WEBHOOK_SECRET is not set' })
    .min(MIN_SECRET_LENGTH, `RDI_WEBHOOK_SECRET must be at least ${MIN_SECRET_LENGTH} characters (try: openssl rand -hex 32)`),
  RDI_HOST: z.string().min(1).default('127.0.0.1'),
  RDI_PORT: port.default(8787),
  RDI_MAX_BODY_BYTES: positiveInt.max(1_048_576).default(65_536),
  RDI_RATE_LIMIT_PER_MINUTE: positiveInt.max(10_000).default(60),
  RDI_RATE_LIMIT_BURST: positiveInt.max(1_000).default(10),
  RDI_SIGNATURE_TOLERANCE_SECONDS: positiveInt.max(900).default(300),
});

export type ServerConfig = z.infer<typeof ServerConfigSchema>;

export const ClientConfigSchema = ServerConfigSchema.pick({ RDI_WEBHOOK_SECRET: true });
export type ClientConfig = z.infer<typeof ClientConfigSchema>;
