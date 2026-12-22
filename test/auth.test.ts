import assert from "node:assert/strict";
import { test } from "node:test";
import { SignJWT, generateKeyPair } from "jose";
import { signedInEmail } from "../src/auth.ts";

const team = "https://team.example";
const { privateKey, publicKey } = await generateKeyPair("RS256");
const other = await generateKeyPair("RS256");

const sign = (claims: Record<string, unknown>, { aud = "app", iss = team, exp = "1h", key = privateKey } = {}) =>
  new SignJWT(claims).setProtectedHeader({ alg: "RS256" }).setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime(exp).sign(key);
const email = (token: string | null, aud = "app") =>
  signedInEmail(new Request("https://x.example", { headers: token ? { "cf-access-jwt-assertion": token } : {} }), team, aud, async () => publicKey);

test("a valid token gives the lower-cased email", async () => {
  assert.equal(await email(await sign({ email: "Me@Example.com" })), "me@example.com");
});

test("anything else is refused", async () => {
  const claims = { email: "me@example.com" };
  assert.equal(await email(null), null);
  assert.equal(await email("nonsense"), null);
  assert.equal(await email(await sign(claims, { aud: "another-app" })), null);
  assert.equal(await email(await sign(claims, { iss: "https://evil.example" })), null);
  assert.equal(await email(await sign(claims, { exp: "-1h" })), null);
  assert.equal(await email(await sign(claims, { key: other.privateKey })), null);
  assert.equal(await email(await sign({})), null);
  assert.equal(await email(await sign(claims), ""), null);
});
