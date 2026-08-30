const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};
const MAX_BODY_BYTES = 64 * 1024;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { ...JSON_HEADERS, ...init.headers }
  });
}

function error(status, code, message, details) {
  return json({ error: { code, message, ...(details ? { details } : {}) } }, { status });
}

function methodNotAllowed(allowed) {
  return error(405, "method_not_allowed", "Method not allowed", { allowed });
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isInteger(value, min, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function isBase64(value, minLength = 1, maxLength = 48 * 1024) {
  return typeof value === "string"
    && value.length >= minLength
    && value.length <= maxLength
    && BASE64.test(value);
}

function isIsoTimestamp(value) {
  return typeof value === "string" && ISO_TIMESTAMP.test(value) && Number.isFinite(Date.parse(value));
}

function isIsoDate(value) {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function encryptedPayload(value) {
  if (!isObject(value)
    || !isBase64(value.ciphertext)
    || !isBase64(value.iv, 16, 32)
    || !isInteger(value.encryptionVersion, 1, 100)) {
    throw new TypeError("Invalid encrypted payload");
  }
  return value;
}

async function readJson(request) {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim();
  if (contentType !== "application/json") {
    throw Object.assign(new TypeError("Content-Type must be application/json"), { status: 415 });
  }
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    throw Object.assign(new RangeError("Request body is too large"), { status: 413 });
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    throw Object.assign(new RangeError("Request body is too large"), { status: 413 });
  }
  try {
    const value = JSON.parse(text);
    if (!isObject(value)) throw new TypeError("JSON body must be an object");
    return value;
  } catch (parseError) {
    if (parseError instanceof SyntaxError) throw new TypeError("Request body is not valid JSON");
    throw parseError;
  }
}

async function requireIdentity(context) {
  if (!context?.access || typeof context.access.getIdentity !== "function") {
    throw Object.assign(new Error("Cloudflare Access identity is required"), { status: 401 });
  }
  const identity = await context.access.getIdentity();
  if (!identity?.email) {
    throw Object.assign(new Error("Cloudflare Access identity is required"), { status: 401 });
  }
}

function keyConfigFromRow(row) {
  return row && {
    version: row.version,
    kdf: row.kdf,
    hash: row.hash,
    iterations: row.iterations,
    salt: row.salt,
    verifier: {
      ciphertext: row.verifier_ciphertext,
      iv: row.verifier_iv,
      encryptionVersion: row.verifier_encryption_version
    },
    createdAt: row.created_at
  };
}

function profileFromRow(row) {
  return row && {
    encrypted: {
      ciphertext: row.ciphertext,
      iv: row.iv,
      encryptionVersion: row.encryption_version
    },
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function entryFromRow(row) {
  return row && {
    entryDate: row.entry_date,
    timezone: row.timezone,
    encrypted: {
      ciphertext: row.ciphertext,
      iv: row.iv,
      encryptionVersion: row.encryption_version
    },
    revision: row.revision,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at
  };
}

function conflict(entity, currentRevision) {
  return error(409, "revision_conflict", `${entity} has changed`, { currentRevision });
}

async function keyConfigRoute(request, env) {
  if (request.method === "GET") {
    const row = await env.DB.prepare("SELECT * FROM key_config WHERE id = 1").first();
    return row ? json({ keyConfig: keyConfigFromRow(row) })
      : error(404, "not_found", "Key configuration not found");
  }
  if (request.method !== "PUT") return methodNotAllowed(["GET", "PUT"]);
  const body = await readJson(request);
  const verifier = encryptedPayload(body.verifier);
  if (body.version !== 1 || body.kdf !== "PBKDF2" || body.hash !== "SHA-256"
    || !isInteger(body.iterations, 100_000, 10_000_000)
    || !isBase64(body.salt, 40, 64) || !isIsoTimestamp(body.createdAt)) {
    throw new TypeError("Invalid key configuration");
  }
  const result = await env.DB.prepare(`
    INSERT OR IGNORE INTO key_config (
      id, version, kdf, hash, iterations, salt,
      verifier_ciphertext, verifier_iv, verifier_encryption_version, created_at
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    body.version, body.kdf, body.hash, body.iterations, body.salt,
    verifier.ciphertext, verifier.iv, verifier.encryptionVersion, body.createdAt
  ).run();
  if (result.meta.changes !== 1) {
    return error(409, "key_config_exists", "Key configuration already exists");
  }
  return json({ keyConfig: body }, { status: 201 });
}

async function profileRevision(env) {
  const row = await env.DB.prepare("SELECT revision FROM encrypted_profile WHERE id = 1").first();
  return row?.revision ?? null;
}

async function profileRoute(request, env) {
  if (request.method === "GET") {
    const row = await env.DB.prepare("SELECT * FROM encrypted_profile WHERE id = 1").first();
    return row ? json({ profile: profileFromRow(row) }) : error(404, "not_found", "Profile not found");
  }
  if (request.method !== "PUT") return methodNotAllowed(["GET", "PUT"]);
  const body = await readJson(request);
  const encrypted = encryptedPayload(body.encrypted);
  if (body.expectedRevision === null) {
    const result = await env.DB.prepare(`
      INSERT OR IGNORE INTO encrypted_profile (id, ciphertext, iv, encryption_version, revision)
      VALUES (1, ?, ?, ?, 1)
    `).bind(encrypted.ciphertext, encrypted.iv, encrypted.encryptionVersion).run();
    if (result.meta.changes !== 1) return conflict("Profile", await profileRevision(env));
  } else {
    if (!isInteger(body.expectedRevision, 1)) throw new TypeError("Invalid expectedRevision");
    const result = await env.DB.prepare(`
      UPDATE encrypted_profile
      SET ciphertext = ?, iv = ?, encryption_version = ?, revision = revision + 1,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = 1 AND revision = ?
    `).bind(
      encrypted.ciphertext, encrypted.iv, encrypted.encryptionVersion, body.expectedRevision
    ).run();
    if (result.meta.changes !== 1) return conflict("Profile", await profileRevision(env));
  }
  const row = await env.DB.prepare("SELECT * FROM encrypted_profile WHERE id = 1").first();
  return json({ profile: profileFromRow(row) }, { status: body.expectedRevision === null ? 201 : 200 });
}

async function entryRevision(env, entryDate) {
  const row = await env.DB.prepare(
    "SELECT revision FROM journal_entries WHERE entry_date = ?"
  ).bind(entryDate).first();
  return row?.revision ?? null;
}

async function entryRoute(request, env, entryDate) {
  if (!isIsoDate(entryDate)) return error(400, "invalid_date", "Entry date must use YYYY-MM-DD");
  if (request.method === "GET") {
    const row = await env.DB.prepare(
      "SELECT * FROM journal_entries WHERE entry_date = ?"
    ).bind(entryDate).first();
    return row ? json({ entry: entryFromRow(row) }) : error(404, "not_found", "Entry not found");
  }
  if (request.method === "DELETE") {
    const body = await readJson(request);
    if (!isInteger(body.expectedRevision, 1)) throw new TypeError("Invalid expectedRevision");
    const result = await env.DB.prepare(`
      UPDATE journal_entries
      SET revision = revision + 1, deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE entry_date = ? AND revision = ? AND deleted_at IS NULL
    `).bind(entryDate, body.expectedRevision).run();
    if (result.meta.changes !== 1) return conflict("Entry", await entryRevision(env, entryDate));
    const row = await env.DB.prepare(
      "SELECT * FROM journal_entries WHERE entry_date = ?"
    ).bind(entryDate).first();
    return json({ entry: entryFromRow(row) });
  }
  if (request.method !== "PUT") return methodNotAllowed(["GET", "PUT", "DELETE"]);
  const body = await readJson(request);
  const encrypted = encryptedPayload(body.encrypted);
  if (typeof body.timezone !== "string" || body.timezone.length < 1 || body.timezone.length > 255
    || !isIsoTimestamp(body.clientUpdatedAt)) {
    throw new TypeError("Invalid entry metadata");
  }
  if (body.expectedRevision === null) {
    const result = await env.DB.prepare(`
      INSERT OR IGNORE INTO journal_entries (
        entry_date, timezone, ciphertext, iv, encryption_version, revision, client_updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?)
    `).bind(
      entryDate, body.timezone, encrypted.ciphertext, encrypted.iv,
      encrypted.encryptionVersion, body.clientUpdatedAt
    ).run();
    if (result.meta.changes !== 1) return conflict("Entry", await entryRevision(env, entryDate));
  } else {
    if (!isInteger(body.expectedRevision, 1)) throw new TypeError("Invalid expectedRevision");
    const result = await env.DB.prepare(`
      UPDATE journal_entries
      SET timezone = ?, ciphertext = ?, iv = ?, encryption_version = ?,
          revision = revision + 1, client_updated_at = ?, deleted_at = NULL,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE entry_date = ? AND revision = ?
    `).bind(
      body.timezone, encrypted.ciphertext, encrypted.iv, encrypted.encryptionVersion,
      body.clientUpdatedAt, entryDate, body.expectedRevision
    ).run();
    if (result.meta.changes !== 1) return conflict("Entry", await entryRevision(env, entryDate));
  }
  const row = await env.DB.prepare(
    "SELECT * FROM journal_entries WHERE entry_date = ?"
  ).bind(entryDate).first();
  return json({ entry: entryFromRow(row) }, { status: body.expectedRevision === null ? 201 : 200 });
}

async function changesRoute(request, env, url) {
  if (request.method !== "GET") return methodNotAllowed(["GET"]);
  const cursorText = url.searchParams.get("cursor") ?? "0";
  const limitText = url.searchParams.get("limit") ?? "50";
  if (!/^\d+$/.test(cursorText) || !/^\d+$/.test(limitText)) {
    return error(400, "invalid_pagination", "cursor and limit must be non-negative integers");
  }
  const cursor = Number(cursorText);
  const limit = Number(limitText);
  if (!Number.isSafeInteger(cursor) || cursor < 0 || !isInteger(limit, 1, 100)) {
    return error(400, "invalid_pagination", "limit must be between 1 and 100");
  }
  const result = await env.DB.prepare(`
    SELECT change_id, entity_type, entity_key, operation, revision, changed_at
    FROM sync_changes WHERE change_id > ? ORDER BY change_id LIMIT ?
  `).bind(cursor, limit + 1).all();
  const rows = result.results ?? [];
  const page = rows.slice(0, limit).map(row => ({
    changeId: row.change_id,
    entityType: row.entity_type,
    entityKey: row.entity_key,
    operation: row.operation,
    revision: row.revision,
    changedAt: row.changed_at
  }));
  return json({
    changes: page,
    cursor: page.at(-1)?.changeId ?? cursor,
    hasMore: rows.length > limit
  });
}

async function apiRequest(request, env, context, url) {
  if (url.pathname === "/api/health") {
    if (request.method !== "GET") return methodNotAllowed(["GET"]);
    try {
      await env.DB.prepare("SELECT 1").first();
      return json({ ok: true, database: "connected" });
    } catch (healthError) {
      console.error("D1 health check failed", healthError);
      return json({ ok: false, database: "unavailable" }, { status: 503 });
    }
  }
  await requireIdentity(context);
  if (url.pathname === "/api/key-config") return keyConfigRoute(request, env);
  if (url.pathname === "/api/profile") return profileRoute(request, env);
  if (url.pathname === "/api/changes") return changesRoute(request, env, url);
  const entryMatch = url.pathname.match(/^\/api\/entries\/(.+)$/);
  if (entryMatch) {
    let entryDate;
    try {
      entryDate = decodeURIComponent(entryMatch[1]);
    } catch {
      return error(400, "invalid_date", "Entry date must use YYYY-MM-DD");
    }
    return entryRoute(request, env, entryDate);
  }
  return error(404, "not_found", "API endpoint not found");
}

export async function handleRequest(request, env, context = {}) {
  const url = new URL(request.url);
  try {
    if (url.pathname.startsWith("/api/")) return await apiRequest(request, env, context, url);
    return env.ASSETS.fetch(request);
  } catch (requestError) {
    const status = requestError.status ?? (requestError instanceof TypeError ? 400 : 500);
    if (status >= 500) console.error("Worker request failed", requestError);
    const code = status === 401 ? "unauthorized"
      : status === 413 ? "payload_too_large"
        : status === 415 ? "unsupported_media_type"
          : status === 400 ? "invalid_request" : "internal_error";
    return error(status, code, status >= 500 ? "Internal server error" : requestError.message);
  }
}

export default { fetch: handleRequest };
