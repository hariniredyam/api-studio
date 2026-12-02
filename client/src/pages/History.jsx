import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiFetch, readApiResponse } from "../api.js";
import "./History.css";

function formatRequestTime(value) {
  if (!value) return "—";

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function History() {
  const navigate = useNavigate();
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadHistory() {
    try {
      const response = await apiFetch("/api/request-history");
      const payload = await readApiResponse(response);

      if (!response.ok || !payload.success) {
        throw new Error(payload.message || "Could not load request history.");
      }

      setHistory(payload.history || []);
      setError("");
    } catch (loadError) {
      setError(`Could not load request history: ${loadError.message}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadHistory();
  }, []);

  async function removeHistoryEntry(entry) {
    setError("");

    try {
      const response = await apiFetch(`/api/request-history/${entry.id}`, {
        method: "DELETE",
      });
      const payload = await readApiResponse(response);

      if (!response.ok || !payload.success) {
        throw new Error(payload.message || "Could not delete this history entry.");
      }

      setHistory((current) => current.filter((item) => item.id !== entry.id));
    } catch (removeError) {
      setError(`Could not delete history entry: ${removeError.message}`);
    }
  }

  async function clearHistory() {
    if (!window.confirm("Are you sure you want to clear all request history?")) return;

    try {
      const response = await apiFetch("/api/request-history", {
        method: "DELETE",
      });
      const payload = await readApiResponse(response);

      if (!response.ok || !payload.success) {
        throw new Error(payload.message || "Could not clear request history.");
      }

      setHistory([]);
      setError("");
    } catch (clearError) {
      setError(`Could not clear request history: ${clearError.message}`);
    }
  }

  return (
    <main className="history-page">
      <header className="history-header">
        <h1>Request History</h1>
        <p>Review previous API requests and run them again.</p>
      </header>

      {error && <p className="history-message" role="alert">{error}</p>}

      {loading ? (
        <p className="history-message" role="status">Loading request history...</p>
      ) : history.length === 0 && !error ? (
        <section className="history-empty" aria-live="polite">
          <h2>No request history yet.</h2>
          <p>Send a request from the API Testing page to see it here.</p>
        </section>
      ) : !loading && history.length > 0 ? (
        <section className="history-panel" aria-label="Previous API requests">
          <div className="history-panel-heading">
            <h2>Previous requests</h2>
            <div className="history-panel-actions">
              <span>
                {history.length} {history.length === 1 ? "request" : "requests"}
              </span>
              <button
                className="history-clear-button"
                type="button"
                onClick={clearHistory}
              >
                Clear All History
              </button>
            </div>
          </div>
          <div className="history-columns" aria-hidden="true">
            <span>Method</span>
            <span>Request URL</span>
            <span>Status</span>
            <span>Request time</span>
            <span>Response time</span>
            <span />
          </div>
          <div className="history-list">
            {history.map((entry, index) => {
              const request = entry.request || {};
              const method = request.method || "GET";
              const methodClass = ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)
                ? method.toLowerCase()
                : "other";

              return (
                <article className="history-item" key={entry.id ?? index}>
                  <span className={`history-method history-method-${methodClass}`}>
                    {method}
                  </span>
                  <p className="history-url">{request.url || "No URL available"}</p>
                  <span className="history-status">{entry.status ?? "—"}</span>
                  <time className="history-created-at" dateTime={entry.createdAt || undefined}>
                    {formatRequestTime(entry.createdAt)}
                  </time>
                  <span className="history-response-time">
                    {entry.responseTimeMs == null ? "—" : `${entry.responseTimeMs} ms`}
                  </span>
                  <div className="history-actions">
                    <button
                      className="history-run-button"
                      type="button"
                      onClick={() => navigate("/api-testing", { state: { request } })}
                    >
                      Run Again
                    </button>
                    <button
                      className="history-remove-button"
                      type="button"
                      onClick={() => removeHistoryEntry(entry)}
                    >
                      Remove
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}
    </main>
  );
}

export default History;
