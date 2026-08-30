export class ApiError extends Error {
  constructor(message, { status = 0, code = "network_error", details = null, cause } = {}) {
    super(message, { cause });
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseResponse(response) {
  const contentType = response.headers.get("content-type") ?? "";
  const body = contentType.includes("application/json") ? await response.json() : null;
  if (!response.ok) {
    throw new ApiError(body?.error?.message ?? `Request failed with status ${response.status}`, {
      status: response.status,
      code: body?.error?.code ?? "http_error",
      details: body?.error?.details ?? null
    });
  }
  return body;
}

export function createApiClient(fetcher = globalThis.fetch.bind(globalThis)) {
  async function request(path, options = {}) {
    let response;
    try {
      response = await fetcher(path, {
        credentials: "same-origin",
        cache: "no-store",
        ...options,
        headers: options.body
          ? { "content-type": "application/json", ...options.headers }
          : options.headers
      });
    } catch (cause) {
      throw new ApiError("The server is unreachable", { code: "network_error", cause });
    }
    return parseResponse(response);
  }

  return {
    getKeyConfig: () => request("/api/key-config"),
    createKeyConfig: config => request("/api/key-config", {
      method: "PUT",
      body: JSON.stringify(config)
    }),
    getProfile: () => request("/api/profile"),
    putProfile: body => request("/api/profile", { method: "PUT", body: JSON.stringify(body) }),
    getEntry: entryDate => request(`/api/entries/${encodeURIComponent(entryDate)}`),
    putEntry: (entryDate, body) => request(`/api/entries/${encodeURIComponent(entryDate)}`, {
      method: "PUT",
      body: JSON.stringify(body)
    }),
    deleteEntry: (entryDate, expectedRevision) => request(`/api/entries/${encodeURIComponent(entryDate)}`, {
      method: "DELETE",
      body: JSON.stringify({ expectedRevision })
    }),
    getChanges: (cursor, limit = 50) => request(`/api/changes?cursor=${cursor}&limit=${limit}`)
  };
}

export const api = createApiClient();
