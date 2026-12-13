import crypto from 'node:crypto';
import path from 'node:path';

export interface DownloadTokenPayload {
  orderId: string;
  productId: string;
  userId: string;
  fileId: string;
  nonce: string;
  exp: number;
}

export interface SessionTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: 'admin' | 'customer';
  exp: number;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function signHmac(data: string, secret: string): string {
  return base64UrlEncode(crypto.createHmac('sha256', secret).update(data).digest());
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derivedHex = crypto.scryptSync(password, salt, 64).toString('hex');
  return timingSafeEqualStr(derivedHex, expectedHex);
}

export function timingSafeSecretMatch(input: string, expected: string): boolean {
  const h1 = crypto.createHash('sha256').update(input).digest();
  const h2 = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(h1, h2);
}

export function signDownloadToken(
  payload: Omit<DownloadTokenPayload, 'exp' | 'nonce'>,
  secret: string,
  ttlSeconds = 120
): { token: string; expiresAt: string } {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const fullPayload: DownloadTokenPayload = {
    ...payload,
    nonce: crypto.randomBytes(12).toString('hex'),
    exp,
  };
  const encoded = base64UrlEncode(JSON.stringify(fullPayload));
  const sig = signHmac(encoded, secret);
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyDownloadToken(
  token: string,
  secret: string,
  nowMs = Date.now()
): DownloadTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = signHmac(encoded, secret);
  if (!timingSafeEqualStr(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded).toString('utf8')) as DownloadTokenPayload;
    if (
      !parsed ||
      typeof parsed.orderId !== 'string' ||
      typeof parsed.productId !== 'string' ||
      typeof parsed.fileId !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp * 1000 < nowMs) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function signSessionToken(
  payload: Omit<SessionTokenPayload, 'exp'>,
  secret: string,
  ttlSeconds = 60 * 60 * 12
): string {
  const full: SessionTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = base64UrlEncode(JSON.stringify(full));
  const sig = signHmac(encoded, secret);
  return `${encoded}.${sig}`;
}

export function verifySessionToken(
  token: string,
  secret: string,
  nowMs = Date.now()
): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = signHmac(encoded, secret);
  if (!timingSafeEqualStr(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded).toString('utf8')) as SessionTokenPayload;
    if (!parsed || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp * 1000 < nowMs) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function resolveConfinedPath(baseDir: string, unsafeFileName: string): string | null {
  if (!unsafeFileName || typeof unsafeFileName !== 'string') return null;
  const sanitizedBase = path.basename(unsafeFileName);
  if (!sanitizedBase || sanitizedBase !== unsafeFileName) return null;
  if (sanitizedBase.includes('..') || sanitizedBase.includes('/') || sanitizedBase.includes('\\')) {
    return null;
  }
  const absBase = path.resolve(baseDir);
  const resolved = path.resolve(absBase, sanitizedBase);
  if (!resolved.startsWith(absBase + path.sep)) {
    return null;
  }
  return resolved;
}

interface JwkKey {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}

let cachedJwks: { keys: JwkKey[]; expiresAt: number } | null = null;

async function fetchGoogleFirebaseJwks(): Promise<JwkKey[]> {
  if (cachedJwks && cachedJwks.expiresAt > Date.now()) {
    return cachedJwks.keys;
  }
  const res = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error('Failed to load Google public keys');
  }
  const json = (await res.json()) as { keys?: JwkKey[] };
  const keys = json.keys ?? [];
  cachedJwks = { keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  return keys;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  projectId: string
): Promise<VerifiedFirebaseUser | null> {
  if (!idToken || typeof idToken !== 'string') return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;

  try {
    const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    if (header.alg !== 'RS256' || !header.kid) return null;
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (!payload.sub || typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now()) {
      return null;
    }

    const keys = await fetchGoogleFirebaseJwks();
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;

    const pubKey = crypto.createPublicKey({
      key: { kty: jwk.kty, n: jwk.n, e: jwk.e },
      format: 'jwk',
    });

    const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
    const signature = base64UrlDecode(sigB64);
    const valid = crypto.verify('RSA-SHA256', signingInput, pubKey, signature);
    if (!valid) return null;

    return {
      uid: payload.sub,
      email: payload.email ?? '',
      emailVerified: Boolean(payload.email_verified),
      name: payload.name ?? (payload.email ? payload.email.split('@')[0] : 'User'),
    };
  } catch {
    return null;
  }
}
