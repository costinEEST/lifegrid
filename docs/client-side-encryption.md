# Client-side encryption and key management

This document describes LifeGrid's browser encryption design and records the commands used to implement and validate it.

## Table of contents

- [Security goals](#security-goals)
- [Cryptographic design](#cryptographic-design)
- [Key lifecycle](#key-lifecycle)
- [Encrypted local storage](#encrypted-local-storage)
- [Legacy plaintext migration](#legacy-plaintext-migration)
- [Limitations and recovery](#limitations-and-recovery)
- [Implementation steps](#implementation-steps)
- [Commands executed](#commands-executed)
- [Validation boundary](#validation-boundary)
- [Browser acceptance log](#browser-acceptance-log)
- [Official references](#official-references)

## Security goals

- Journal text and profile values are encrypted before storage or future synchronization.
- The password and derived AES key are never persisted.
- Cloudflare will receive only encrypted payloads and non-secret metadata.
- Every encryption uses authenticated encryption and a unique IV.
- Ciphertext cannot be moved between records without authentication failing.
- Existing plaintext IndexedDB records are upgraded after the first successful unlock.

This protects data at rest from direct inspection of IndexedDB or a future D1 export. It does not protect plaintext while the application is unlocked, from malicious browser extensions, from compromised JavaScript served to the browser, or from a compromised device.

## Cryptographic design

| Parameter | Value |
| --- | --- |
| Password KDF | PBKDF2-HMAC-SHA-256 |
| Iterations | 600,000 |
| Salt | 32 random bytes per LifeGrid key configuration |
| Content cipher | AES-GCM-256 |
| IV | 12 random bytes per encryption |
| Authentication tag | 128 bits |
| Stored encoding | Base64 |
| Crypto format version | `1` |

PBKDF2 is used because it is available through the browser's native Web Crypto API without third-party runtime code. OWASP currently recommends 600,000 iterations for PBKDF2-HMAC-SHA-256. The work factor is stored in the key configuration so a future version can migrate it.

AES-GCM provides confidentiality and authentication. Additional authenticated data binds each payload to a versioned context:

```text
lifegrid:v1:verifier
lifegrid:v1:profile
lifegrid:v1:entry:YYYY-MM-DD
```

As a result, an entry encrypted for one date cannot be decrypted as another entry or as profile data.

## Key lifecycle

1. On first use, the user creates a password of at least 12 characters.
2. The browser generates a random 32-byte salt.
3. Web Crypto derives a non-extractable AES-GCM-256 key.
4. LifeGrid encrypts a constant verifier with that key.
5. IndexedDB stores only the public KDF configuration, salt, and encrypted verifier.
6. The password fields are cleared and the key remains only in JavaScript memory.
7. On a later visit, the password derives a candidate key and decrypts the verifier.
8. Manual lock, 15 minutes of inactivity, or page termination releases the in-memory key reference and clears sensitive UI fields.

The key is created with `extractable: false`, so Web Crypto does not permit exporting its raw bytes.

## Encrypted local storage

IndexedDB schema version `2` adds a `crypto` object store. It contains the non-secret key configuration under `key-config`.

The `settings/profile` record now contains an encrypted JSON payload rather than plaintext date of birth and preferences. Each `entries` record retains synchronization metadata but replaces its `text` property with:

```json
{
  "encrypted": {
    "ciphertext": "Base64…",
    "iv": "Base64…",
    "encryptionVersion": 1
  }
}
```

Only the journal text is inside the encrypted entry payload. Entry date, timezone, revision, timestamps, and synchronization state remain metadata, matching the documented D1 privacy boundary.

## Legacy plaintext migration

After a key is created or successfully unlocked, LifeGrid checks for V1 IndexedDB records:

- a settings record containing `value` is encrypted and replaced;
- an entry containing `text` is encrypted and replaced;
- already encrypted records are skipped.

Migration is intentionally repeatable. If the browser closes halfway through, the next unlock encrypts only the remaining legacy records. The application does not begin normal operation until the migration completes.

## Limitations and recovery

LifeGrid cannot recover a forgotten password. The password, raw key, and plaintext verifier are not stored anywhere. The user should keep the password in a trusted password manager.

Changing the password and exporting an encrypted recovery backup are not implemented in this stage. They must be added before relying on LifeGrid as the sole copy of important journal data.

The key configuration currently exists only in local IndexedDB. A later authenticated synchronization stage will copy its public fields to D1 so another trusted device can derive the same key.

## Implementation steps

1. Validate Web Crypto and password-hardening parameters against W3C and OWASP documentation.
2. Add dependency-free PBKDF2 and AES-GCM helpers in `js/crypto.js`.
3. Add the IndexedDB `crypto` store and raw record accessors.
4. Add `js/secure-store.js` to encrypt/decrypt profile and entry payloads.
5. Add first-use setup, unlock, manual lock, and inactivity lock UI.
6. Migrate legacy plaintext records after unlock.
7. Add automated cryptographic behavior tests.
8. Add the new modules to the service-worker app shell.
9. Build and validate the Worker without deployment.

## Commands executed

### 1. Inspect the existing storage and application flow

```sh
sed -n '1,240p' js/db.js
sed -n '1,240p' js/app.js
sed -n '1,220p' index.html
sed -n '1,260p' css/app.css
```

Result: confirmed that V1 stored profile settings and journal `text` directly in IndexedDB.

### 2. Run automated tests

```sh
npm test
```

Expected coverage:

- JSON encryption/decryption round trip;
- unique IV and ciphertext for identical plaintext;
- non-extractable derived key;
- incorrect-password rejection;
- unsafe or unsupported KDF configuration rejection;
- modified-ciphertext rejection;
- record-context authentication.

Recorded result on 2026-08-30: all seven tests passed with zero failures.

### 3. Build production static assets

```sh
npm run build
```

Expected result: `dist/` contains the new crypto and secure-storage modules.

Recorded result on 2026-08-30: passed. The build completed and copied both `crypto.js` and `secure-store.js` into `dist/js/`.

### 4. Check JavaScript syntax and repository whitespace

```sh
for file in js/*.js worker/*.js scripts/*.mjs tests/*.mjs sw.js; do
  node --check "$file" || exit 1
done
git diff --check
```

Recorded result on 2026-08-30: all syntax and whitespace checks passed.

The generated bundle was also inspected with:

```sh
rg -n 'crypto.js|secure-store.js' dist/sw.js dist/js dist/index.html
```

Recorded result: the application imports both modules and the service worker precaches both files.

### 5. Validate the Cloudflare bundle without deployment

```sh
npx --yes wrangler@latest deploy --dry-run
```

Expected result: Wrangler includes the new frontend modules and reports `DB` and `ASSETS`, then exits without uploading or changing production.

Recorded result on 2026-08-30 with Wrangler `4.127.1`: passed. Wrangler read 13 static assets, reported both bindings, and exited in dry-run mode. No deployment or remote D1 operation occurred.

## Validation boundary

The cryptographic primitives and failure cases are covered by automated Node.js tests using the same Web Crypto API surface. The production bundle and service-worker membership are also verified.

This environment did not provide an automated browser with persistent IndexedDB, so the first-use setup form, reload/unlock flow, 15-minute inactivity lock, and migration of a real pre-existing browser database still require a manual browser acceptance test before deployment.

## Browser acceptance log

### 2026-08-30: first-use persistence and Firefox unlock regression

Manual steps performed:

1. start LifeGrid at `http://localhost:8787`;
2. create the encryption password;
3. save a date of birth;
4. shut down and restart the laptop;
5. restart the local application and attempt to unlock.

The initial setup and IndexedDB persistence succeeded. Unlock failed in Firefox with:

```text
TypeError: FormData constructor: Argument 1 is not an object.
```

Cause: the handler read `event.currentTarget` after an asynchronous boundary. DOM `currentTarget` is only guaranteed while the event listener is being invoked and was `null` after `await getCryptoConfig()`.

Fix: capture the form and password synchronously before the first `await`, then use those stable local values during key derivation. This does not reset or modify the existing key configuration or encrypted data.

Firefox also requested an injected `installHook.js.map`. Wrangler returned the application HTML because SPA fallback was enabled, so Firefox reported a source-map JSON parsing warning. LifeGrid uses hash navigation and does not require a server-side SPA fallback. `not_found_handling` was changed to `none`, allowing missing source maps and other unknown paths to return a normal 404.

Required retest:

1. rebuild/restart `npm run dev`;
2. reload `http://localhost:8787`;
3. unlock with the original password;
4. confirm that the previously saved date of birth is restored;
5. confirm that the `FormData` exception no longer appears.

Acceptance result on 2026-08-30: passed. The complete 12-step browser checklist was repeated successfully after restarting Wrangler and refreshing the application. Unlock with the original password restored the persisted data, and the previous `FormData` failure no longer occurred.

## Official references

- [W3C Web Cryptography Level 2](https://www.w3.org/TR/WebCryptoAPI/)
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [OWASP Cryptographic Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html)
