import { UnauthorizedException } from "@nestjs/common";
import { OAuth2Client } from "google-auth-library";

const client = new OAuth2Client();

/**
 * Every OAuth client ID whose tokens we accept: GOOGLE_CLIENT_IDS (web, iOS, Android) plus
 * GOOGLE_WEB_CLIENT_ID, so a web-only setup needs just that one setting.
 */
export function googleClientIds(env: NodeJS.ProcessEnv = process.env): string[] {
  const ids = [...(env.GOOGLE_CLIENT_IDS ?? "").split(","), env.GOOGLE_WEB_CLIENT_ID ?? ""].map((s) => s.trim()).filter(Boolean);
  return [...new Set(ids)];
}

/**
 * Verifies a Google ID token (from Google Identity Services on web or Google Sign-In on
 * mobile). The audience must be one of our OAuth client IDs: web, iOS and Android each have one.
 */
export async function verifyGoogleIdToken(idToken: string) {
  const audience = googleClientIds();
  if (!audience.length) throw new UnauthorizedException("Google sign-in is not configured on this server");
  try {
    const ticket = await client.verifyIdToken({ idToken, audience });
    const p = ticket.getPayload();
    if (!p?.sub || !p.email || !p.email_verified) throw new Error("unverified email");
    return { googleId: p.sub, email: p.email.toLowerCase(), name: p.name ?? p.email.split("@")[0]!, avatarUrl: p.picture ?? null };
  } catch {
    throw new UnauthorizedException("Google sign-in failed");
  }
}
