import crypto from "node:crypto";
import type { AnchorType } from "@phantom/domain";

const AES_GCM_ALGO = "aes-256-gcm" as const;
const AES_256_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const HEX_64_RE = /^[0-9a-fA-F]{64}$/;

export const DEV_FALLBACK_ENCRYPTION_KEY_HEX =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
export const DEV_FALLBACK_HMAC_KEY_HEX =
  "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";

const KNOWN_DEV_FALLBACK_KEY_HEXES = new Set([
  DEV_FALLBACK_ENCRYPTION_KEY_HEX,
  DEV_FALLBACK_HMAC_KEY_HEX,
  crypto.createHash("sha256").update("phantom-local-dev-enc-key-v1").digest("hex"),
  crypto.createHash("sha256").update("phantom-local-dev-hmac-key-v1").digest("hex")
]);

export interface KeyMaterial {
  keyId: string;
  key: Buffer;
}

export interface KmsKeyProvider {
  getEncryptionKey(keyId?: string): Promise<KeyMaterial>;
  getHmacKey(keyId?: string): Promise<KeyMaterial>;
}

export interface LocalDevKeyProviderOptions {
  keyId?: string;
  encryptionKey?: Buffer | string;
  hmacKey?: Buffer | string;
}

function parseKeyMaterial(raw: Buffer | string, label: string): Buffer {
  const buf =
    typeof raw === "string"
      ? /^[0-9a-fA-F]{64}$/.test(raw)
        ? Buffer.from(raw, "hex")
        : Buffer.from(raw, "base64")
      : raw;
  if (buf.length !== AES_256_KEY_BYTES) {
    throw new Error(`${label} must be exactly ${AES_256_KEY_BYTES} bytes.`);
  }
  return buf;
}

/**
 * Local development key provider for non-production environments.
 * Production deployments must inject a KMS-backed KmsKeyProvider.
 */
export class LocalDevKeyProvider implements KmsKeyProvider {
  private readonly keyId: string;
  private readonly encryptionKey: Buffer;
  private readonly hmacKey: Buffer;

  constructor(options: LocalDevKeyProviderOptions = {}) {
    const isProd = process.env["NODE_ENV"] === "production";
    const envEnc = process.env["PHANTOM_DEV_ENCRYPTION_KEY"];
    const envHmac = process.env["PHANTOM_DEV_HMAC_KEY"];

    if (isProd && (!options.encryptionKey && !envEnc || !options.hmacKey && !envHmac)) {
      throw new Error("LocalDevKeyProvider cannot use fallback keys in production.");
    }

    this.keyId = options.keyId ?? "local-dev-v1";
    this.encryptionKey = options.encryptionKey
      ? parseKeyMaterial(options.encryptionKey, "encryptionKey")
      : envEnc
        ? parseKeyMaterial(envEnc, "PHANTOM_DEV_ENCRYPTION_KEY")
        : crypto.createHash("sha256").update("phantom-local-dev-enc-key-v1").digest();

    this.hmacKey = options.hmacKey
      ? parseKeyMaterial(options.hmacKey, "hmacKey")
      : envHmac
        ? parseKeyMaterial(envHmac, "PHANTOM_DEV_HMAC_KEY")
        : crypto.createHash("sha256").update("phantom-local-dev-hmac-key-v1").digest();
  }

  async getEncryptionKey(keyId?: string): Promise<KeyMaterial> {
    if (keyId && keyId !== this.keyId) {
      throw new Error(`Unknown encryption keyId: ${keyId}`);
    }
    return { keyId: this.keyId, key: this.encryptionKey };
  }

  async getHmacKey(keyId?: string): Promise<KeyMaterial> {
    if (keyId && keyId !== this.keyId) {
      throw new Error(`Unknown HMAC keyId: ${keyId}`);
    }
    return { keyId: this.keyId, key: this.hmacKey };
  }
}

export interface EnvKeyProviderOptions {
  encryptionKeyHex?: string;
  hmacKeyHex?: string;
  keyId?: string;
  isProduction?: boolean;
}

function parseValidatedHexKey(
  raw: string | undefined,
  label: string,
  isProduction: boolean
): Buffer {
  if (!raw || !raw.trim()) {
    throw new Error(`${label} is required and must be a 64-character hexadecimal key.`);
  }
  const trimmed = raw.trim();
  if (!HEX_64_RE.test(trimmed)) {
    throw new Error(`${label} must be a 64-character hexadecimal key (32 bytes).`);
  }
  if (isProduction && KNOWN_DEV_FALLBACK_KEY_HEXES.has(trimmed.toLowerCase())) {
    throw new Error(`${label} cannot use a known development fallback key in production.`);
  }
  return Buffer.from(trimmed, "hex");
}

/**
 * Environment-backed key provider for production and staging deployments.
 * Requires explicit 64-char hex keys and rejects known dev fallback keys in production.
 */
export class EnvKeyProvider implements KmsKeyProvider {
  private readonly keyId: string;
  private readonly encryptionKey: Buffer;
  private readonly hmacKey: Buffer;

  constructor(options: EnvKeyProviderOptions = {}) {
    const isProduction = options.isProduction ?? process.env["NODE_ENV"] === "production";
    this.keyId = options.keyId || process.env["PHANTOM_KEY_ID"] || "local-dev-v1";
    this.encryptionKey = parseValidatedHexKey(
      options.encryptionKeyHex,
      "PHANTOM_ENVELOPE_KEY_HEX",
      isProduction
    );
    this.hmacKey = parseValidatedHexKey(
      options.hmacKeyHex,
      "PHANTOM_HMAC_KEY_HEX",
      isProduction
    );
  }

  async getEncryptionKey(keyId?: string): Promise<KeyMaterial> {
    if (keyId && keyId !== this.keyId) {
      throw new Error(`Unknown encryption keyId: ${keyId}`);
    }
    return { keyId: this.keyId, key: this.encryptionKey };
  }

  async getHmacKey(keyId?: string): Promise<KeyMaterial> {
    if (keyId && keyId !== this.keyId) {
      throw new Error(`Unknown HMAC keyId: ${keyId}`);
    }
    return { keyId: this.keyId, key: this.hmacKey };
  }
}

/**
 * Resolves the appropriate KmsKeyProvider from environment variables.
 * Production requires EnvKeyProvider with valid non-fallback 64-char hex keys.
 */
export function resolveKeyProviderFromEnv(
  env: Record<string, string | undefined> = process.env
): KmsKeyProvider {
  const keyId = env["PHANTOM_KEY_ID"] || undefined;
  if (env["NODE_ENV"] === "production") {
    return new EnvKeyProvider({
      encryptionKeyHex: env["PHANTOM_ENVELOPE_KEY_HEX"],
      hmacKeyHex: env["PHANTOM_HMAC_KEY_HEX"],
      keyId,
      isProduction: true
    });
  }
  return new LocalDevKeyProvider({
    encryptionKey: env["PHANTOM_ENVELOPE_KEY_HEX"],
    hmacKey: env["PHANTOM_HMAC_KEY_HEX"],
    keyId
  });
}

export interface EncryptedEnvelope {
  alg: typeof AES_GCM_ALGO;
  keyId: string;
  iv: string;
  authTag: string;
  ciphertext: string;
}

/**
 * AES-256-GCM envelope cipher backed by a KmsKeyProvider.
 */
export class EnvelopeCipher {
  constructor(private readonly keyProvider: KmsKeyProvider) {}

  async encrypt(plaintext: string | Buffer, aad?: string): Promise<EncryptedEnvelope> {
    const { keyId, key } = await this.keyProvider.getEncryptionKey();
    if (key.length !== AES_256_KEY_BYTES) {
      throw new Error("Envelope encryption key must be 32 bytes.");
    }
    const iv = crypto.randomBytes(GCM_IV_BYTES);
    const cipher = crypto.createCipheriv(AES_GCM_ALGO, key, iv);
    if (aad !== undefined) {
      cipher.setAAD(Buffer.from(aad, "utf8"));
    }
    const input = typeof plaintext === "string" ? Buffer.from(plaintext, "utf8") : plaintext;
    const encrypted = Buffer.concat([cipher.update(input), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
      alg: AES_GCM_ALGO,
      keyId,
      iv: iv.toString("base64"),
      authTag: authTag.toString("base64"),
      ciphertext: encrypted.toString("base64")
    };
  }

  async decrypt(envelope: EncryptedEnvelope, aad?: string): Promise<Buffer> {
    if (envelope.alg !== AES_GCM_ALGO) {
      throw new Error(`Unsupported cipher algorithm: ${String(envelope.alg)}`);
    }
    const { key } = await this.keyProvider.getEncryptionKey(envelope.keyId);
    if (key.length !== AES_256_KEY_BYTES) {
      throw new Error("Envelope decryption key must be 32 bytes.");
    }
    const iv = Buffer.from(envelope.iv, "base64");
    const authTag = Buffer.from(envelope.authTag, "base64");
    const ciphertext = Buffer.from(envelope.ciphertext, "base64");

    const decipher = crypto.createDecipheriv(AES_GCM_ALGO, key, iv);
    decipher.setAuthTag(authTag);
    if (aad !== undefined) {
      decipher.setAAD(Buffer.from(aad, "utf8"));
    }
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  }

  async decryptUtf8(envelope: EncryptedEnvelope, aad?: string): Promise<string> {
    const buf = await this.decrypt(envelope, aad);
    return buf.toString("utf8");
  }
}

/**
 * Workspace-prefixed HMAC-SHA256 for anchor lookup.
 * Never uses plain SHA-256 for low-entropy phone numbers or email addresses.
 */
export function computeAnchorLookupHmac(
  workspaceId: string,
  anchorType: AnchorType,
  normalisedValue: string,
  hmacKey: Buffer | string
): string {
  if (!workspaceId.trim()) {
    throw new Error("workspaceId is required for anchor HMAC computation.");
  }
  if (!normalisedValue.trim()) {
    throw new Error("normalisedValue is required for anchor HMAC computation.");
  }
  const keyBuf = typeof hmacKey === "string" ? Buffer.from(hmacKey, "utf8") : hmacKey;
  if (keyBuf.length === 0) {
    throw new Error("hmacKey must not be empty.");
  }
  return crypto
    .createHmac("sha256", keyBuf)
    .update(`${workspaceId}:${anchorType}:${normalisedValue}`, "utf8")
    .digest("hex");
}

/**
 * Cryptographic hash for high-entropy one-time challenge tokens and session tokens.
 */
export function hashToken(token: string): string {
  if (!token) {
    throw new Error("Token must not be empty.");
  }
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Constant-time string comparison for verifying HMACs or token hashes.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
