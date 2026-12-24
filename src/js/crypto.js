// === CRYPTO MODULE ===
// PBKDF2 key derivation, AES-GCM encrypt/decrypt, XOR+Base64 obfuscation.

const PBKDF2_ITERATIONS = 600_000;
const AES_GCM_IV_LENGTH = 12; // 96 bits
const SALT_LENGTH = 16;       // 128 bits

// Fixed XOR seed for obfuscation (light protection against casual DevTools reading)
const OBF_SEED = 's3cr3t_k3y_2024_offline_vault';

// ---- Key Derivation ----

async function deriveKey(password, saltBase64, iterations = PBKDF2_ITERATIONS) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits', 'deriveKey']
  );

  const saltBytes = base64ToBytes(saltBase64);

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// ---- AES-GCM Encrypt ----

async function encryptVault(vaultObj, password, saltBase64, iterations = PBKDF2_ITERATIONS) {
  const key = await deriveKey(password, saltBase64, iterations);
  const iv = crypto.getRandomValues(new Uint8Array(AES_GCM_IV_LENGTH));
  const enc = new TextEncoder();
  const plaintext = enc.encode(JSON.stringify(vaultObj));

  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintext
  );

  // Concatenate IV (12) + ciphertext → Base64
  const combined = new Uint8Array(iv.length + ciphertext.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(ciphertext), iv.length);

  return bytesToBase64(combined);
}

// ---- AES-GCM Decrypt ----

async function decryptVault(ciphertextB64, password, saltBase64, iterations = PBKDF2_ITERATIONS) {
  const key = await deriveKey(password, saltBase64, iterations);
  const combined = base64ToBytes(ciphertextB64);

  const iv = combined.slice(0, AES_GCM_IV_LENGTH);
  const ciphertext = combined.slice(AES_GCM_IV_LENGTH);

  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext
  );

  const dec = new TextDecoder();
  return JSON.parse(dec.decode(plaintext));
}

// ---- Obfuscation (XOR + Base64) ----

function _xorKey() {
  // Deterministic key derived from seed
  const enc = new TextEncoder();
  return enc.encode(OBF_SEED);
}

function obfuscate(plaintext) {
  const key = _xorKey();
  const data = new TextEncoder().encode(plaintext);
  const result = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    result[i] = data[i] ^ key[i % key.length];
  }
  return bytesToBase64(result);
}

function deobfuscate(obfuscated) {
  const key = _xorKey();
  const data = base64ToBytes(obfuscated);
  const result = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    result[i] = data[i] ^ key[i % key.length];
  }
  return new TextDecoder().decode(result);
}

// ---- Generate random salt ----

function generateSalt() {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
  return bytesToBase64(salt);
}

// ---- Integrity & export-token helpers ----
// Fast primitives (SHA-256 / HMAC) used for local integrity checks and the
// tamper-evident backup bundle. These run on the main thread (no PBKDF2 here).

function bytesToHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return bytesToHex(new Uint8Array(digest));
}

// The date that keys the backup JSON is used as a second salt for the meta:
// PBKDF2(senha, metaSalt) — so the date is authenticated by the encryption
// itself (change the date → salt changes → meta does not decrypt).
async function deriveMetaSaltB64(dataKey) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode('passcreative:meta:' + dataKey)
  );
  return bytesToBase64(new Uint8Array(digest));
}

async function hmacSha256Hex(keyB64, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    base64ToBytes(keyB64),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return bytesToHex(new Uint8Array(sig));
}

// Constant-time verification through WebCrypto: verify() compares the tag
// without leaking timing information. Returns false for any malformed input.
async function hmacSha256VerifyHex(keyB64, message, signatureHex) {
  if (typeof signatureHex !== 'string' || !/^[0-9a-f]{64}$/i.test(signatureHex)) {
    return false;
  }
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      base64ToBytes(keyB64),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const signature = hexToBytes(signatureHex);
    return await crypto.subtle.verify(
      'HMAC',
      key,
      signature,
      new TextEncoder().encode(message)
    );
  } catch {
    return false;
  }
}

// Random export token (32 bytes), stored INSIDE the encrypted vault — it only
// exists after a successful unlock and is used to HMAC the backup bundle.
// Deliberately NOT derived from the password: a derived verifier would be an
// offline brute-force oracle for the dumped localStorage.
function generateTokenB64() {
  return bytesToBase64(crypto.getRandomValues(new Uint8Array(32)));
}

// ---- Base64 helpers (no padding, URL-safe-ish) ----

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
