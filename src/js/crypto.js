// === CRYPTO MODULE ===
// PBKDF2 key derivation, AES-GCM encrypt/decrypt, XOR+Base64 obfuscation.

const PBKDF2_ITERATIONS = 600_000;
const AES_GCM_IV_LENGTH = 12; // 96 bits
const SALT_LENGTH = 16;       // 128 bits

// Fixed XOR seed for obfuscation (light protection against casual DevTools reading)
const OBF_SEED = 's3cr3t_k3y_2024_offline_vault';

// ---- Key Derivation ----

async function deriveKey(password, saltBase64) {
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
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// ---- AES-GCM Encrypt ----

async function encryptVault(vaultObj, password, saltBase64) {
  const key = await deriveKey(password, saltBase64);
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

async function decryptVault(ciphertextB64, password, saltBase64) {
  const key = await deriveKey(password, saltBase64);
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
