import { createRemoteJWKSet, customFetch, jwtVerify, type JWTVerifyGetKey } from "jose";

import { AppError } from "./errors";

export interface User {
  id: string;
  email: string;
  name: string;
}

export function isLocalRequest(request: Request, env: Env): boolean {
  return (
    env.LOCAL_DEV === "true" &&
    ["rio.dev.hexly.ai", "127.0.0.1", "localhost"].includes(new URL(request.url).hostname)
  );
}

export async function verifyAccess(
  token: string,
  team: string,
  audience: string,
  keys: JWTVerifyGetKey,
): Promise<User> {
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: `https://${team}.cloudflareaccess.com`,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat", "sub", "email"],
    });
    if (
      typeof payload.sub !== "string" ||
      !payload.sub ||
      typeof payload.email !== "string" ||
      !payload.email
    )
      throw new Error("Not a human identity");
    return {
      id: payload.sub,
      email: payload.email,
      name: typeof payload.name === "string" ? payload.name : payload.email.split("@")[0],
    };
  } catch {
    throw new AppError(
      401,
      "LOGIN_REQUIRED",
      "Your session has expired. Reload Rio to sign in again.",
    );
  }
}

export async function authenticate(request: Request, env: Env): Promise<User> {
  if (isLocalRequest(request, env)) {
    return { id: "local-developer", email: "local@rio.dev.hexly.ai", name: "You" };
  }
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) throw new AppError(401, "LOGIN_REQUIRED", "Sign in to Rio to continue.");
  const issuer = `https://${env.ACCESS_TEAM}.cloudflareaccess.com`;
  const keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`), {
    [customFetch]: (url, options) =>
      fetch(url, { ...options, cf: { cacheTtl: 3600, cacheEverything: true } }),
  });
  return verifyAccess(token, env.ACCESS_TEAM, env.ACCESS_AUD, keys);
}
