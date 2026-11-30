import crypto from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEV_FALLBACK_ENCRYPTION_KEY_HEX,
  DEV_FALLBACK_HMAC_KEY_HEX,
  EnvelopeCipher,
  EnvKeyProvider,
  LocalDevKeyProvider,
  resolveKeyProviderFromEnv
} from "@phantom/privacy";

const VALID_ENC_KEY_HEX = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const VALID_HMAC_KEY_HEX = "09f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a";

const SHA256_DEV_ENC_HEX = crypto
  .createHash("sha256")
  .update("phantom-local-dev-enc-key-v1")
  .digest("hex");
const SHA256_DEV_HMAC_HEX = crypto
  .createHash("sha256")
  .update("phantom-local-dev-hmac-key-v1")
  .digest("hex");

function captureThrownError(fn: () => unknown): Error {
  try {
    fn();
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
  throw new Error("Expected function to throw, but it did not.");
}

describe("Privacy: EnvKeyProvider & resolveKeyProviderFromEnv", () => {
  const originalNodeEnv = process.env["NODE_ENV"];
  const originalKeyId = process.env["PHANTOM_KEY_ID"];

  afterEach(() => {
    if (originalNodeEnv === undefined) {
      delete process.env["NODE_ENV"];
    } else {
      process.env["NODE_ENV"] = originalNodeEnv;
    }
    if (originalKeyId === undefined) {
      delete process.env["PHANTOM_KEY_ID"];
    } else {
      process.env["PHANTOM_KEY_ID"] = originalKeyId;
    }
  });

  it("round-trips EnvelopeCipher encrypt and decrypt with EnvKeyProvider", async () => {
    const provider = new EnvKeyProvider({
      encryptionKeyHex: VALID_ENC_KEY_HEX,
      hmacKeyHex: VALID_HMAC_KEY_HEX,
      isProduction: true
    });
    const cipher = new EnvelopeCipher(provider);
    const aad = "wsp_test_001:email";
    const plaintext = "person@phantom-demo.example";

    const envelope = await cipher.encrypt(plaintext, aad);
    expect(envelope.keyId).toBe("local-dev-v1");
    expect(envelope.alg).toBe("aes-256-gcm");

    const decrypted = await cipher.decryptUtf8(envelope, aad);
    expect(decrypted).toBe(plaintext);

    const encMat = await provider.getEncryptionKey();
    const hmacMat = await provider.getHmacKey();
    expect(encMat.key.equals(Buffer.from(VALID_ENC_KEY_HEX, "hex"))).toBe(true);
    expect(hmacMat.key.equals(Buffer.from(VALID_HMAC_KEY_HEX, "hex"))).toBe(true);
  });

  it("decrypts LocalDevKeyProvider (local-dev-v1) envelopes using EnvKeyProvider with matching 64-hex keys", async () => {
    const devProvider = new LocalDevKeyProvider({
      encryptionKey: VALID_ENC_KEY_HEX,
      hmacKey: VALID_HMAC_KEY_HEX
    });
    const devCipher = new EnvelopeCipher(devProvider);
    const aad = "wsp_compat_001:phone";
    const plaintext = "+919876543210";

    const envelope = await devCipher.encrypt(plaintext, aad);
    expect(envelope.keyId).toBe("local-dev-v1");

    const prodProvider = new EnvKeyProvider({
      encryptionKeyHex: VALID_ENC_KEY_HEX,
      hmacKeyHex: VALID_HMAC_KEY_HEX,
      isProduction: true
    });
    const prodCipher = new EnvelopeCipher(prodProvider);
    expect(await prodCipher.decryptUtf8(envelope, aad)).toBe(plaintext);
  });

  it("respects PHANTOM_KEY_ID when provided and defaults to local-dev-v1", async () => {
    process.env["PHANTOM_KEY_ID"] = "prod-kms-v2";
    const provider = new EnvKeyProvider({
      encryptionKeyHex: VALID_ENC_KEY_HEX,
      hmacKeyHex: VALID_HMAC_KEY_HEX,
      isProduction: true
    });
    const enc = await provider.getEncryptionKey();
    expect(enc.keyId).toBe("prod-kms-v2");
  });

  it("rejects missing keys in NODE_ENV=production without leaking secrets", () => {
    process.env["NODE_ENV"] = "production";

    const errMissingEnc = captureThrownError(() =>
      resolveKeyProviderFromEnv({
        NODE_ENV: "production",
        PHANTOM_HMAC_KEY_HEX: VALID_HMAC_KEY_HEX
      })
    );
    expect(errMissingEnc.message).toContain("PHANTOM_ENVELOPE_KEY_HEX");
    expect(errMissingEnc.message).not.toContain(VALID_HMAC_KEY_HEX);

    const errMissingHmac = captureThrownError(() =>
      resolveKeyProviderFromEnv({
        NODE_ENV: "production",
        PHANTOM_ENVELOPE_KEY_HEX: VALID_ENC_KEY_HEX
      })
    );
    expect(errMissingHmac.message).toContain("PHANTOM_HMAC_KEY_HEX");
    expect(errMissingHmac.message).not.toContain(VALID_ENC_KEY_HEX);
  });

  it("rejects malformed non-64-hex keys in NODE_ENV=production without echoing input", () => {
    const malformedInputs = [
      "short-key",
      "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz",
      Buffer.alloc(32, 0xab).toString("base64")
    ];

    for (const bad of malformedInputs) {
      const errEnc = captureThrownError(
        () =>
          new EnvKeyProvider({
            encryptionKeyHex: bad,
            hmacKeyHex: VALID_HMAC_KEY_HEX,
            isProduction: true
          })
      );
      expect(errEnc.message).toContain("PHANTOM_ENVELOPE_KEY_HEX");
      expect(errEnc.message).not.toContain(bad);
      expect(errEnc.message).not.toContain(VALID_HMAC_KEY_HEX);

      const errHmac = captureThrownError(
        () =>
          new EnvKeyProvider({
            encryptionKeyHex: VALID_ENC_KEY_HEX,
            hmacKeyHex: bad,
            isProduction: true
          })
      );
      expect(errHmac.message).toContain("PHANTOM_HMAC_KEY_HEX");
      expect(errHmac.message).not.toContain(bad);
      expect(errHmac.message).not.toContain(VALID_ENC_KEY_HEX);
    }
  });

  it("rejects known dev fallback keys (hex and SHA-256 fallback hashes) in NODE_ENV=production", () => {
    const forbiddenFallbacks = [
      DEV_FALLBACK_ENCRYPTION_KEY_HEX,
      DEV_FALLBACK_ENCRYPTION_KEY_HEX.toUpperCase(),
      DEV_FALLBACK_HMAC_KEY_HEX,
      SHA256_DEV_ENC_HEX,
      SHA256_DEV_HMAC_HEX
    ];

    for (const fallbackKey of forbiddenFallbacks) {
      const errEnc = captureThrownError(() =>
        resolveKeyProviderFromEnv({
          NODE_ENV: "production",
          PHANTOM_ENVELOPE_KEY_HEX: fallbackKey,
          PHANTOM_HMAC_KEY_HEX: VALID_HMAC_KEY_HEX
        })
      );
      expect(errEnc.message).toContain("PHANTOM_ENVELOPE_KEY_HEX");
      expect(errEnc.message).not.toContain(fallbackKey);
      expect(errEnc.message).not.toContain(VALID_HMAC_KEY_HEX);

      const errHmac = captureThrownError(() =>
        resolveKeyProviderFromEnv({
          NODE_ENV: "production",
          PHANTOM_ENVELOPE_KEY_HEX: VALID_ENC_KEY_HEX,
          PHANTOM_HMAC_KEY_HEX: fallbackKey
        })
      );
      expect(errHmac.message).toContain("PHANTOM_HMAC_KEY_HEX");
      expect(errHmac.message).not.toContain(fallbackKey);
      expect(errHmac.message).not.toContain(VALID_ENC_KEY_HEX);
    }
  });

  it("resolves EnvKeyProvider in production with valid keys and LocalDevKeyProvider in non-production", async () => {
    const prodProvider = resolveKeyProviderFromEnv({
      NODE_ENV: "production",
      PHANTOM_ENVELOPE_KEY_HEX: VALID_ENC_KEY_HEX,
      PHANTOM_HMAC_KEY_HEX: VALID_HMAC_KEY_HEX
    });
    expect(prodProvider).toBeInstanceOf(EnvKeyProvider);

    const devProvider = resolveKeyProviderFromEnv({
      NODE_ENV: "development"
    });
    expect(devProvider).toBeInstanceOf(LocalDevKeyProvider);
    const devEnc = await devProvider.getEncryptionKey();
    expect(devEnc.keyId).toBe("local-dev-v1");
    expect(devEnc.key.length).toBe(32);
  });
});
