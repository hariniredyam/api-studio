const AUTH_TOKEN_KEY = "api_testing_platform_token";
const AUTH_USER_KEY = "api_testing_platform_user";

export function getStoredAuthToken() {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function clearStoredAuth() {
  try {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
  } catch {
    // Ignore storage availability issues.
  }
}

export function buildApiUrl(path) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const backendUrl = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

  if (!backendUrl) {
    return normalizedPath;
  }

  return `${backendUrl}${normalizedPath}`;
}

export async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = getStoredAuthToken();

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(buildApiUrl(path), {
    ...options,
    headers,
  });

  if (response.status === 401 || response.status === 403) {
    clearStoredAuth();
    if (window.location.pathname !== "/login") {
      window.location.assign("/login");
    }
  }

  return response;
}

export async function readApiResponse(response) {
  const text = await response.text();
  let payload;

  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    const preview = text.replace(/\s+/g, " ").slice(0, 160);
    throw new Error(
      `Expected a JSON response from the backend (HTTP ${response.status})${
        preview ? `: ${preview}` : "."
      }`,
    );
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("The backend returned an unexpected JSON response.");
  }

  return payload;
}
