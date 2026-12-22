import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

let keys: JWTVerifyGetKey | undefined;

/**
 * Returns the signed-in email address, or null. Fails closed: without a valid Cloudflare Access token nobody gets in.
 * Checked here as well as through ctx.access, which Cloudflare leaves unset in some setups, such as static assets.
 */
export async function signedInEmail(
  request: Request, teamDomain: string, audience: string, getKey?: JWTVerifyGetKey,
): Promise<string | null> {
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token || !teamDomain || !audience) return null;
  try {
    keys ??= createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`));
    const { payload } = await jwtVerify(token, getKey ?? keys, { issuer: teamDomain, audience, algorithms: ["RS256"] });
    return typeof payload.email === "string" && payload.email ? payload.email.toLowerCase() : null;
  } catch (error) {
    console.warn("sign-in token rejected", String(error));
    return null;
  }
}
