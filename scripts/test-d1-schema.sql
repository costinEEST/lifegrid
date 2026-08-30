-- Local-only behavioral verification for the initial D1 schema.

DELETE FROM sync_changes;
DELETE FROM journal_entries;
DELETE FROM encrypted_profile;

INSERT INTO encrypted_profile (id, ciphertext, iv)
VALUES (1, 'encrypted-profile', 'profile-iv');

UPDATE encrypted_profile
SET ciphertext = 'updated-encrypted-profile',
    iv = 'updated-profile-iv',
    revision = 2,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 1 AND revision = 1;

INSERT INTO journal_entries (
  entry_date,
  timezone,
  ciphertext,
  iv,
  client_updated_at
) VALUES (
  '2026-08-30',
  'Europe/Bucharest',
  'encrypted-entry',
  'entry-iv',
  '2026-08-30T15:00:00.000Z'
);

UPDATE journal_entries
SET ciphertext = 'updated-encrypted-entry',
    iv = 'updated-entry-iv',
    revision = 2,
    client_updated_at = '2026-08-30T15:05:00.000Z',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE entry_date = '2026-08-30' AND revision = 1;

UPDATE journal_entries
SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    revision = 3,
    client_updated_at = '2026-08-30T15:10:00.000Z',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE entry_date = '2026-08-30' AND revision = 2;

SELECT entity_type, entity_key, operation, revision
FROM sync_changes
ORDER BY change_id;
