-- LifeGrid D1 schema
-- Application content is encrypted in the browser before it reaches D1.

CREATE TABLE encrypted_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ciphertext TEXT NOT NULL CHECK (length(ciphertext) > 0),
  iv TEXT NOT NULL CHECK (length(iv) > 0),
  encryption_version INTEGER NOT NULL DEFAULT 1 CHECK (encryption_version > 0),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE journal_entries (
  entry_date TEXT PRIMARY KEY CHECK (
    length(entry_date) = 10 AND date(entry_date) = entry_date
  ),
  timezone TEXT NOT NULL CHECK (length(timezone) BETWEEN 1 AND 255),
  ciphertext TEXT NOT NULL CHECK (length(ciphertext) > 0),
  iv TEXT NOT NULL CHECK (length(iv) > 0),
  encryption_version INTEGER NOT NULL DEFAULT 1 CHECK (encryption_version > 0),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  client_updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at TEXT
);

CREATE TABLE sync_changes (
  change_id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('profile', 'entry')),
  entity_key TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('upsert', 'delete')),
  revision INTEGER NOT NULL CHECK (revision > 0),
  changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX journal_entries_updated_at_idx
  ON journal_entries(updated_at);

CREATE INDEX journal_entries_deleted_at_idx
  ON journal_entries(deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX sync_changes_entity_idx
  ON sync_changes(entity_type, entity_key, change_id);

CREATE TRIGGER encrypted_profile_revision_guard
BEFORE UPDATE ON encrypted_profile
FOR EACH ROW
WHEN NEW.revision != OLD.revision + 1
BEGIN
  SELECT RAISE(ABORT, 'profile revision must increase by exactly one');
END;

CREATE TRIGGER journal_entries_revision_guard
BEFORE UPDATE ON journal_entries
FOR EACH ROW
WHEN NEW.revision != OLD.revision + 1
BEGIN
  SELECT RAISE(ABORT, 'entry revision must increase by exactly one');
END;

CREATE TRIGGER journal_entries_date_guard
BEFORE UPDATE OF entry_date ON journal_entries
FOR EACH ROW
WHEN NEW.entry_date != OLD.entry_date
BEGIN
  SELECT RAISE(ABORT, 'entry date is immutable');
END;

CREATE TRIGGER encrypted_profile_after_insert
AFTER INSERT ON encrypted_profile
FOR EACH ROW
BEGIN
  INSERT INTO sync_changes (entity_type, entity_key, operation, revision)
  VALUES ('profile', '1', 'upsert', NEW.revision);
END;

CREATE TRIGGER encrypted_profile_after_update
AFTER UPDATE ON encrypted_profile
FOR EACH ROW
BEGIN
  INSERT INTO sync_changes (entity_type, entity_key, operation, revision)
  VALUES ('profile', '1', 'upsert', NEW.revision);
END;

CREATE TRIGGER journal_entries_after_insert
AFTER INSERT ON journal_entries
FOR EACH ROW
BEGIN
  INSERT INTO sync_changes (entity_type, entity_key, operation, revision)
  VALUES (
    'entry',
    NEW.entry_date,
    CASE WHEN NEW.deleted_at IS NULL THEN 'upsert' ELSE 'delete' END,
    NEW.revision
  );
END;

CREATE TRIGGER journal_entries_after_update
AFTER UPDATE ON journal_entries
FOR EACH ROW
BEGIN
  INSERT INTO sync_changes (entity_type, entity_key, operation, revision)
  VALUES (
    'entry',
    NEW.entry_date,
    CASE WHEN NEW.deleted_at IS NULL THEN 'upsert' ELSE 'delete' END,
    NEW.revision
  );
END;
