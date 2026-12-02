export const REQUESTS_KEY = "api-testing-platform.requests";
export const HISTORY_KEY = "api-testing-platform.history";

export function readStoredItems(key) {
  const value = localStorage.getItem(key);
  if (!value) return [];

  const parsed = JSON.parse(value);
  if (!Array.isArray(parsed)) {
    throw new Error("Saved browser data has an unexpected format.");
  }
  return parsed;
}
