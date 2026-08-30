-- Public key-derivation configuration used by trusted clients.
-- Passwords and derived encryption keys must never be stored here.

CREATE TABLE key_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL CHECK (version > 0),
  kdf TEXT NOT NULL CHECK (kdf = 'PBKDF2'),
  hash TEXT NOT NULL CHECK (hash = 'SHA-256'),
  iterations INTEGER NOT NULL CHECK (iterations BETWEEN 100000 AND 10000000),
  salt TEXT NOT NULL CHECK (length(salt) BETWEEN 40 AND 64),
  verifier_ciphertext TEXT NOT NULL CHECK (length(verifier_ciphertext) > 0),
  verifier_iv TEXT NOT NULL CHECK (length(verifier_iv) > 0),
  verifier_encryption_version INTEGER NOT NULL CHECK (verifier_encryption_version > 0),
  created_at TEXT NOT NULL,
  stored_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
