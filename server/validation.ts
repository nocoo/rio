import { z } from "zod";

import { liveVoices } from "../shared/voice";
import { AppError } from "./errors";

export const idSchema = z.string().uuid();
export const gatewaySchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    machine: z.string().trim().min(1).max(80),
    profile: z.string().trim().min(1).max(60),
    url: z
      .string()
      .trim()
      .max(255)
      .transform((value) => {
        let url: URL;
        try {
          url = new URL(value);
        } catch {
          throw new AppError(
            400,
            "INVALID_GATEWAY_URL",
            "Enter the HTTPS hostname protected by Cloudflare Access.",
          );
        }
        if (
          url.protocol !== "https:" ||
          url.port ||
          url.username ||
          url.password ||
          url.search ||
          url.hash ||
          url.pathname !== "/" ||
          !/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(url.hostname) ||
          /\.(localhost|local|internal|test|invalid)$/i.test(url.hostname)
        ) {
          throw new AppError(
            400,
            "INVALID_GATEWAY_URL",
            "Use a public HTTPS hostname without a port or path.",
          );
        }
        return url.origin;
      }),
    accessClientId: z.string().trim().max(512),
    accessClientSecret: z.string().trim().max(2048),
    apiKey: z.string().trim().max(2048),
    voice: z.enum(liveVoices),
    prompt: z.string().trim().max(4000),
    approvalMode: z.enum(["ask", "auto"]),
  })
  .strict();

export const conversationSchema = z
  .object({ gatewayId: idSchema, title: z.string().trim().min(1).max(100).optional() })
  .strict();
export const runSchema = z
  .object({ input: z.string().trim().min(1).max(16000), requestId: idSchema })
  .strict();
export const steerSchema = z.object({ input: z.string().trim().min(1).max(4000) }).strict();
export const approvalSchema = z
  .object({ requestId: z.string().trim().min(1).max(256), choice: z.enum(["once", "deny"]) })
  .strict();

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new AppError(
      400,
      "INVALID_INPUT",
      result.error.issues
        .map((issue) => `${issue.path.join(".") || "request"}: ${issue.message}`)
        .join("; "),
    );
  return result.data;
}

export function assertOrigin(request: Request, origin: string): void {
  if (
    !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
    request.headers.get("Origin") !== origin
  ) {
    throw new AppError(403, "INVALID_ORIGIN", "This action must come from your Rio window.");
  }
}
