import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch, readApiResponse } from "../api.js";
import { downloadDocumentation } from "../documentation.js";
import "./Documentation.css";

function formatJsonText(value) {
  if (!value?.trim()) return "";

  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

function hasObjectValues(value) {
  if (!value?.trim()) return false;

  try {
    const parsed = JSON.parse(value);
    return !parsed || typeof parsed !== "object" || Array.isArray(parsed)
      ? true
      : Object.keys(parsed).length > 0;
  } catch {
    return true;
  }
}

function formatExampleBody(body) {
  if (typeof body !== "string") return JSON.stringify(body, null, 2);

  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

function Documentation() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exportMessage, setExportMessage] = useState("");

  function exportDocumentation() {
    setExportMessage("");

    try {
      downloadDocumentation(requests);
      setExportMessage("API documentation exported.");
    } catch (exportError) {
      setExportMessage(`Could not export API documentation: ${exportError.message}`);
    }
  }

  useEffect(() => {
    let active = true;

    async function loadSavedRequests() {
      try {
        const response = await apiFetch("/api/saved-requests");
        const payload = await readApiResponse(response);

        if (!response.ok || !payload.success) {
          throw new Error(payload.message || "Could not load saved requests.");
        }

        if (active) {
          setRequests(payload.requests || []);
        }
      } catch (loadError) {
        if (active) {
          setError(`Could not load saved requests: ${loadError.message}`);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadSavedRequests();

    return () => {
      active = false;
    };
  }, []);

  const collectionGroups = requests.reduce((groups, request) => {
    const collection = request.collection?.trim() || "Default";
    if (!groups.has(collection)) groups.set(collection, []);
    groups.get(collection).push(request);
    return groups;
  }, new Map());

  return (
    <main className="documentation-page">
      <header className="documentation-header">
        <div>
          <h1>API Documentation</h1>
          <p>Documentation generated from your saved requests and actual responses.</p>
        </div>
        <button
          className="documentation-export-button"
          type="button"
          onClick={exportDocumentation}
          disabled={loading || requests.length === 0}
        >
          Export API docs
        </button>
      </header>

      {exportMessage && (
        <p
          className="documentation-message"
          role={exportMessage.startsWith("Could not") ? "alert" : "status"}
        >
          {exportMessage}
        </p>
      )}

      {error ? (
        <p className="documentation-message" role="alert">{error}</p>
      ) : loading ? (
        <p className="documentation-message" role="status">Loading saved requests...</p>
      ) : requests.length === 0 ? (
        <section className="documentation-empty" aria-live="polite">
          <h2>No saved requests yet.</h2>
          <p>Save a request on the API Testing page to generate documentation for it.</p>
          <Link to="/api-testing">Go to API Testing</Link>
        </section>
      ) : (
        <div className="documentation-collections">
          {Array.from(collectionGroups, ([collection, requests]) => (
            <section className="documentation-collection" key={collection}>
              <h2 className="documentation-collection-title">{collection}</h2>
              <div className="documentation-request-list">
                {requests.map((request, index) => {
                  const example = request.exampleResponse;
                  const headers = formatJsonText(request.headersText);
                  const query = formatJsonText(request.queryText);
                  const body = formatJsonText(request.bodyText);

                  return (
                    <article
                      className="documentation-request"
                      key={request.id ?? `${request.name}-${index}`}
                    >
                      <div className="documentation-request-top">
                        <div className="documentation-request-heading">
                          <span className={`documentation-method documentation-method-${(request.method || "GET").toLowerCase()}`}>
                            {request.method || "GET"}
                          </span>
                          <h3>{request.name || `Request ${index + 1}`}</h3>
                        </div>
                        <p className="documentation-url">{request.url || "No URL available"}</p>
                      </div>

                      <div className="documentation-request-content">
                        <section className="documentation-section">
                          <h4>Request details</h4>
                          {hasObjectValues(request.headersText) && (
                            <div className="documentation-detail">
                              <h5>Headers</h5>
                              <pre>{headers}</pre>
                            </div>
                          )}
                          {hasObjectValues(request.queryText) && (
                            <div className="documentation-detail">
                              <h5>Query parameters</h5>
                              <pre>{query}</pre>
                            </div>
                          )}
                          {body && (
                            <div className="documentation-detail">
                              <h5>JSON request body</h5>
                              <pre>{body}</pre>
                            </div>
                          )}
                          {!hasObjectValues(request.headersText)
                            && !hasObjectValues(request.queryText)
                            && !body && (
                              <p className="documentation-muted">No additional request details were saved.</p>
                            )}
                        </section>

                        <section className="documentation-section">
                          <h4>Example response</h4>
                          {!example ? (
                            <p className="documentation-muted">
                              No example response is available.
                            </p>
                          ) : (
                            <>
                              <p className="documentation-response-meta">
                                <span className="documentation-response-stat">
                                  <strong>Status:</strong>
                                  <span>
                                    {example.status ?? "Not available"}
                                    {example.statusText && ` ${example.statusText}`}
                                  </span>
                                </span>
                                {example.responseTimeMs != null && (
                                  <span className="documentation-response-stat">
                                    <strong>Time:</strong>
                                    <span>{example.responseTimeMs} ms</span>
                                  </span>
                                )}
                              </p>
                              {example.headers && Object.keys(example.headers).length > 0 && (
                                <div className="documentation-detail">
                                  <h5>Response headers</h5>
                                  <pre>{JSON.stringify(example.headers, null, 2)}</pre>
                                </div>
                              )}
                              <div className="documentation-detail">
                                <h5>Response body</h5>
                                {example.body === "" || example.body == null ? (
                                  <p className="documentation-muted">The response did not include a body.</p>
                                ) : (
                                  <pre>{formatExampleBody(example.body)}</pre>
                                )}
                              </div>
                            </>
                          )}
                        </section>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}

export default Documentation;
