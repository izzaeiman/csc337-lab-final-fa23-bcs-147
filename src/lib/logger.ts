import pino from "pino";

/**
 * Structured logs: one JSON object per line on stdout, which Vercel collects.
 * Request code does not use this directly. It uses `requestLogger(id)`, so that every
 * line written while handling a request carries that request's correlation id.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { service: "clinic-web" },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: { level: (label) => ({ level: label }) },
  redact: ["password", "accessToken", "authorization", "*.password", "*.accessToken"],
});

export const requestLogger = (correlationId: string) => logger.child({ correlationId });
