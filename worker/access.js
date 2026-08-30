import { createRemoteJWKSet, jwtVerify } from "jose";

const remoteKeySets = new Map();

export class AccessAuthenticationError extends Error {
  constructor(message, { status = 401, code = "unauthorized", cause } = {}) {
    super(message, { cause });
    this.name = "AccessAuthenticationError";
    this.status = status;
    this.code = code;
  }
}

function normalizedTeamDomain(value) {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function remoteKeySet(teamDomain) {
  let keySet = remoteKeySets.get(teamDomain);
  if (!keySet) {
    keySet = createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`));
    remoteKeySets.set(teamDomain, keySet);
  }
  return keySet;
}

export async function verifyAccessJwt(token, env, keySet) {
  const teamDomain = normalizedTeamDomain(env.TEAM_DOMAIN);
  if (!teamDomain || typeof env.POLICY_AUD !== "string" || !env.POLICY_AUD) {
    throw new AccessAuthenticationError("Cloudflare Access is not configured", {
      status: 503,
      code: "access_not_configured"
    });
  }
  if (!token) {
    throw new AccessAuthenticationError("Cloudflare Access token is required");
  }

  try {
    const { payload } = await jwtVerify(token, keySet ?? remoteKeySet(teamDomain), {
      algorithms: ["RS256"],
      issuer: teamDomain,
      audience: env.POLICY_AUD
    });
    if (payload.type !== "app" || typeof payload.email !== "string" || !payload.email) {
      throw new Error("Required identity claims are missing");
    }
    return { email: payload.email, subject: payload.sub ?? null };
  } catch (cause) {
    if (cause instanceof AccessAuthenticationError) throw cause;
    throw new AccessAuthenticationError("Cloudflare Access token is invalid", { cause });
  }
}

export async function requireAccessIdentity(request, env, context) {
  if (context?.access && typeof context.access.getIdentity === "function") {
    const identity = await context.access.getIdentity();
    if (identity?.email) return { email: identity.email, subject: identity.user_uuid ?? null };
  }
  return verifyAccessJwt(request.headers.get("cf-access-jwt-assertion"), env);
}
