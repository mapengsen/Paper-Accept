/**
 * Paper Accept — On-device WebCrypto AES-GCM vault for publisher credentials
 * and LLM API keys.
 *
 * The master AES-GCM-256 key is generated as non-extractable and persisted
 * exclusively inside local IndexedDB. Encrypted payloads live in chrome.storage.local.
 */

const IDB_NAME = 'accept_paper_keystore_v1';
const IDB_STORE = 'keys';
const MASTER_KEY_ID = 'device_master_aes_gcm';
const VAULT_STORAGE_KEY = 'ap_cipher_entries_v1';

function toBase64(bytes) {
  let bin = '';
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < view.length; i += 1) {
    bin += String.fromCharCode(view[i]);
  }
  return btoa(bin);
}

function fromBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function openKeyDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open keystore IndexedDB'));
  });
}

async function idbGet(key) {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function idbSet(key, value) {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function idbClear() {
  if (typeof indexedDB === 'undefined') return;
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

function getDefaultChromeStorage() {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    return {
      async get(key) {
        const res = await chrome.storage.local.get(key);
        return res[key];
      },
      async set(key, value) {
        await chrome.storage.local.set({ [key]: value });
      },
      async remove(key) {
        await chrome.storage.local.remove(key);
      },
    };
  }
  const memory = new Map();
  return {
    async get(key) {
      return memory.get(key);
    },
    async set(key, value) {
      memory.set(key, value);
    },
    async remove(key) {
      memory.delete(key);
    },
  };
}

export class CipherBox {
  constructor(options = {}) {
    this.storage = options.storage || getDefaultChromeStorage();
    this.crypto = options.crypto || globalThis.crypto;
    this.keyProvider = options.keyProvider || null;
    this._cachedKey = null;
  }

  async _getMasterKey() {
    if (this._cachedKey) return this._cachedKey;
    if (this.keyProvider) {
      this._cachedKey = await this.keyProvider();
      return this._cachedKey;
    }

    if (typeof indexedDB !== 'undefined') {
      const existing = await idbGet(MASTER_KEY_ID);
      if (existing) {
        this._cachedKey = existing;
        return existing;
      }
      const freshKey = await this.crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
      await idbSet(MASTER_KEY_ID, freshKey);
      this._cachedKey = freshKey;
      return freshKey;
    }

    // Ephemeral fallback when running outside browser (e.g. unit tests)
    const testKey = await this.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    this._cachedKey = testKey;
    return testKey;
  }

  async encryptJson(payload) {
    const key = await this._getMasterKey();
    const iv = this.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(payload));
    const cipherBuf = await this.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoded
    );
    return {
      v: 1,
      iv: toBase64(iv),
      ct: toBase64(new Uint8Array(cipherBuf)),
    };
  }

  async decryptJson(envelope) {
    if (!envelope || !envelope.iv || !envelope.ct) return null;
    const key = await this._getMasterKey();
    const plainBuf = await this.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(envelope.iv) },
      key,
      fromBase64(envelope.ct)
    );
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  async _readMap() {
    return (await this.storage.get(VAULT_STORAGE_KEY)) || {};
  }

  async putSecret(secretId, payload) {
    const map = await this._readMap();
    map[secretId] = await this.encryptJson(payload);
    await this.storage.set(VAULT_STORAGE_KEY, map);
  }

  async getSecret(secretId) {
    const map = await this._readMap();
    const envelope = map[secretId];
    if (!envelope) return null;
    try {
      return await this.decryptJson(envelope);
    } catch {
      return null;
    }
  }

  async deleteSecret(secretId) {
    const map = await this._readMap();
    if (secretId in map) {
      delete map[secretId];
      await this.storage.set(VAULT_STORAGE_KEY, map);
    }
  }

  async listSecretIds() {
    const map = await this._readMap();
    return Object.keys(map);
  }

  async dumpAllSecrets() {
    const map = await this._readMap();
    const output = {};
    for (const [id, envelope] of Object.entries(map)) {
      try {
        output[id] = await this.decryptJson(envelope);
      } catch {
        // Skip corrupted or foreign-key entries
      }
    }
    return output;
  }

  async restoreAllSecrets(plainMap) {
    const encrypted = {};
    for (const [id, value] of Object.entries(plainMap || {})) {
      encrypted[id] = await this.encryptJson(value);
    }
    await this.storage.set(VAULT_STORAGE_KEY, encrypted);
  }

  async wipeAll() {
    this._cachedKey = null;
    await this.storage.remove(VAULT_STORAGE_KEY);
    await idbClear();
  }
}

export const defaultCipherBox = new CipherBox();
