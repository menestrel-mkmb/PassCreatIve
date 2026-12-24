// === CRYPTO WORKER (Web Worker) ===
// PBKDF2 (600k iterations) + AES-GCM run off the main thread so the UI never
// freezes during verification (~0.2-1s per attempt). Built as a Blob worker so
// the single-file distribution keeps working. Falls back to main-thread crypto
// if the worker cannot be created (restricted file:// contexts, older browsers).

// This function body becomes the worker's own script (serialized via toString).
function vaultWorkerMain() {
  const AES_GCM_IV_LENGTH = 12;

  function bytesToBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  function base64ToBytes(b64) {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function deriveKey(password, saltBase64, iterations) {
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits', 'deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: base64ToBytes(saltBase64), iterations, hash: 'SHA-256' },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptVault(vaultObj, password, saltBase64, iterations) {
    const key = await deriveKey(password, saltBase64, iterations);
    const iv = crypto.getRandomValues(new Uint8Array(AES_GCM_IV_LENGTH));
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(JSON.stringify(vaultObj))
    );
    const combined = new Uint8Array(iv.length + ciphertext.byteLength);
    combined.set(iv);
    combined.set(new Uint8Array(ciphertext), iv.length);
    return bytesToBase64(combined);
  }

  async function decryptVault(ciphertextB64, password, saltBase64, iterations) {
    const key = await deriveKey(password, saltBase64, iterations);
    const combined = base64ToBytes(ciphertextB64);
    const iv = combined.slice(0, AES_GCM_IV_LENGTH);
    const ciphertext = combined.slice(AES_GCM_IV_LENGTH);
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    return JSON.parse(new TextDecoder().decode(plaintext));
  }

  self.onmessage = async (e) => {
    const { id, op, password, saltBase64, ciphertextB64, vaultObj, iterations } = e.data;
    try {
      let result;
      if (op === 'decrypt') {
        result = await decryptVault(ciphertextB64, password, saltBase64, iterations);
      } else if (op === 'encrypt') {
        result = await encryptVault(vaultObj, password, saltBase64, iterations);
      } else {
        throw new Error('Operação desconhecida.');
      }
      self.postMessage({ id, ok: true, result });
    } catch (err) {
      self.postMessage({
        id,
        ok: false,
        name: err && err.name ? err.name : 'Error',
        error: err && err.message ? err.message : String(err),
      });
    }
  };
}

// ---- Main-thread bridge ----

let _cryptoWorker = null;
let _cryptoWorkerSeq = 0;
let _cryptoWorkerFailed = false;
const _cryptoWorkerPending = new Map();

function _getCryptoWorker() {
  if (_cryptoWorkerFailed) return null;
  if (_cryptoWorker) return _cryptoWorker;
  try {
    const source = '(' + vaultWorkerMain.toString() + ')();';
    _cryptoWorker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
    _cryptoWorker.onmessage = (e) => {
      const pending = _cryptoWorkerPending.get(e.data.id);
      if (!pending) return;
      _cryptoWorkerPending.delete(e.data.id);
      if (e.data.ok) pending.resolve(e.data.result);
      else {
        const err = new Error(e.data.error);
        if (e.data.name) err.name = e.data.name;
        pending.reject(err);
      }
    };
    _cryptoWorker.onerror = () => {
      _cryptoWorkerFailed = true;
      const pending = [..._cryptoWorkerPending.values()];
      _cryptoWorkerPending.clear();
      pending.forEach((p) => p.reject(new Error('worker-unavailable')));
    };
    return _cryptoWorker;
  } catch {
    _cryptoWorkerFailed = true;
    return null;
  }
}

function _cryptoCall(op, payload, iterations = PBKDF2_ITERATIONS) {
  const worker = _getCryptoWorker();
  if (!worker) return Promise.reject(new Error('worker-unavailable'));
  return new Promise((resolve, reject) => {
    const id = ++_cryptoWorkerSeq;
    _cryptoWorkerPending.set(id, { resolve, reject });
    worker.postMessage({ id, op, iterations, ...payload });
  });
}

// Async variants used by the service layer. On worker failure they transparently
// fall back to the main-thread implementations in crypto.js.

async function decryptVaultAsync(ciphertextB64, password, saltBase64, iterations = PBKDF2_ITERATIONS) {
  try {
    return await _cryptoCall('decrypt', { ciphertextB64, password, saltBase64 }, iterations);
  } catch (err) {
    if (_cryptoWorkerFailed || err.message === 'worker-unavailable') {
      return decryptVault(ciphertextB64, password, saltBase64, iterations);
    }
    throw err; // real decryption failure (wrong password / tampered vault)
  }
}

async function encryptVaultAsync(vaultObj, password, saltBase64, iterations = PBKDF2_ITERATIONS) {
  try {
    return await _cryptoCall('encrypt', { vaultObj, password, saltBase64 }, iterations);
  } catch (err) {
    if (_cryptoWorkerFailed || err.message === 'worker-unavailable') {
      return encryptVault(vaultObj, password, saltBase64, iterations);
    }
    throw err;
  }
}
