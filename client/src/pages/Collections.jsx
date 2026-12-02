import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiFetch, readApiResponse } from "../api.js";
import "./Collections.css";

async function callApi(path, options = {}) {
  const response = await apiFetch(path, options);
  const payload = await readApiResponse(response);

  if (!response.ok || !payload.success) {
    throw new Error(payload.message || "The request could not be completed.");
  }

  return payload;
}

async function fetchCollectionData() {
  const [requestResult, collectionResult, environmentResult] = await Promise.all([
    callApi("/api/saved-requests"),
    callApi("/api/collections"),
    callApi("/api/environments"),
  ]);

  return {
    requests: requestResult.requests || [],
    collections: collectionResult.collections || [],
    environments: environmentResult.environments || [],
  };
}

function Collections() {
  const [requests, setRequests] = useState([]);
  const [collections, setCollections] = useState([]);
  const [environments, setEnvironments] = useState([]);
  const [runnerEnvironmentId, setRunnerEnvironmentId] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [runningCollection, setRunningCollection] = useState("");
  const navigate = useNavigate();

  async function loadData() {
    try {
      const data = await fetchCollectionData();
      setRequests(data.requests);
      setCollections(data.collections);
      setEnvironments(data.environments);
      setError("");
    } catch (loadError) {
      setError(`Could not load collections: ${loadError.message}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;

    fetchCollectionData()
      .then((data) => {
        if (active) {
          setRequests(data.requests);
          setCollections(data.collections);
          setEnvironments(data.environments);
        }
      })
      .catch((loadError) => {
        if (active) {
          setError(`Could not load collections: ${loadError.message}`);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function importCollectionFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    setImporting(true);
    setError("");

    try {
      const source = await file.text();
      let document = null;
      try {
        document = JSON.parse(source);
      } catch {
        document = null;
      }
      const isPostman =
        document?.info?.schema?.includes("getpostman.com") ||
        Array.isArray(document?.item);
      const result = await apiFetch(
        isPostman ? "/api/import/postman" : "/api/import/openapi",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            isPostman ? { collection: document } : { specText: source },
          ),
        },
      );
      const payload = await readApiResponse(result);
      if (!result.ok || !payload.success) throw new Error(payload.message);
      await loadData();
      setError("");
      window.alert(
        `Imported ${payload.importedCount} request${payload.importedCount === 1 ? "" : "s"} into "${payload.collection}".`,
      );
    } catch (importError) {
      setError(`Could not import file: ${importError.message}`);
    } finally {
      setImporting(false);
      event.target.value = "";
    }
  }

  async function exportPostmanCollection() {
    try {
      const response = await apiFetch("/api/export/postman");
      const payload = await readApiResponse(response);
      if (!response.ok || !payload.success) throw new Error(payload.message);
      const blob = new Blob([JSON.stringify(payload.collection, null, 2)], {
        type: "application/json",
      });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "api-studio-postman-collection.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (exportError) {
      setError(`Could not export collection: ${exportError.message}`);
    }
  }

  async function exportOpenApi(format) {
    try {
      const response = await apiFetch(`/api/export/openapi?format=${format}`);
      const payload = await readApiResponse(response);
      if (!response.ok || !payload.success) throw new Error(payload.message);
      const contents =
        format === "yaml"
          ? payload.document
          : JSON.stringify(payload.document, null, 2);
      const blob = new Blob([contents], {
        type: format === "yaml" ? "application/yaml" : "application/json",
      });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `api-studio-openapi.${format === "yaml" ? "yaml" : "json"}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (exportError) {
      setError(`Could not export OpenAPI document: ${exportError.message}`);
    }
  }

  async function runCollection(collectionName) {
    const items = requests.filter(
      (request) =>
        (request.collection?.trim() || "Default") === collectionName,
    );
    if (items.length === 0) return;

    setRunningCollection(collectionName);
    setError("");
    let passed = 0;
    let failed = 0;
    const failures = [];
    const environment = environments.find(
      (item) => String(item.id) === String(runnerEnvironmentId),
    );

    for (const request of items) {
      try {
        const response = await apiFetch("/api/requests/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            method: request.method || "GET",
            url: request.url,
            headers: request.headers || {},
            query: request.query_params || {},
            body: request.body,
            bodyType: request.bodyType || "json",
            formData: request.bodyData || {},
            urlEncoded: request.bodyData || {},
            rawText: request.bodyText || "",
            assertions: request.tests || [],
            authorization: request.authorization || {},
            environment: environment?.variables || {},
          }),
        });
        const payload = await readApiResponse(response);
        if (!response.ok || !payload.success) {
          throw new Error(payload.message || `HTTP ${response.status}`);
        }
        const assertionFailures =
          payload.testResults?.filter((result) => !result.passed).length || 0;
        if (payload.status >= 400) {
          failed += 1;
          failures.push(`${request.name || request.url}: HTTP ${payload.status}`);
        } else if (assertionFailures > 0) {
          failed += 1;
          const names = payload.testResults
            .filter((result) => !result.passed)
            .map((result) => result.name)
            .join(", ");
          failures.push(`${request.name || request.url}: failed assertions (${names})`);
        } else {
          passed += 1;
        }
      } catch (runError) {
        failed += 1;
        failures.push(`${request.name || request.url}: ${runError.message}`);
      }
    }

    setRunningCollection("");
    const summary = `Collection runner completed: ${passed} passed, ${failed} failed.`;
    window.alert([summary, ...failures].join("\n"));
  }

  async function duplicateRequest(request) {
    try {
      const payloadRequest = {
        name: `${request.name || "Request"} Copy`,
        collection: request.collection || "Default",
        method: request.method || "GET",
        url: request.url || "",
        headersText: JSON.stringify(request.headers || {}, null, 2),
        queryText: JSON.stringify(request.query_params || {}, null, 2),
        bodyText:
          request.body == null
            ? ""
            : typeof request.body === "string"
              ? request.body
              : JSON.stringify(request.body, null, 2),
        folderPath: request.folderPath || "",
        bodyType: request.bodyType || "json",
        bodyData: request.bodyData || {},
        authorization: request.authorization || {},
        preRequestScript: request.preRequestScript || "",
        testScript: request.testScript || "",
        tests: request.tests || [],
      };
      const response = await apiFetch("/api/saved-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadRequest),
      });
      const payload = await readApiResponse(response);
      if (!response.ok || !payload.success) throw new Error(payload.message);
      await loadData();
    } catch (duplicateError) {
      setError(`Could not duplicate request: ${duplicateError.message}`);
    }
  }

  async function renameRequest(request) {
    const name = window.prompt("Request name", request.name || "");
    if (!name?.trim() || name.trim() === request.name) return;

    try {
      const response = await apiFetch(`/api/saved-requests/${request.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          collection: request.collection || "Default",
          method: request.method || "GET",
          url: request.url || "",
          headersText: JSON.stringify(request.headers || {}, null, 2),
          queryText: JSON.stringify(request.query_params || {}, null, 2),
          bodyText:
            request.body == null
              ? ""
              : typeof request.body === "string"
                ? request.body
                : JSON.stringify(request.body, null, 2),
          folderPath: request.folderPath || "",
          bodyType: request.bodyType || "json",
          bodyData: request.bodyData || {},
          authorization: request.authorization || {},
          preRequestScript: request.preRequestScript || "",
          testScript: request.testScript || "",
          tests: request.tests || [],
        }),
      });
      const payload = await readApiResponse(response);
      if (!response.ok || !payload.success) throw new Error(payload.message);
      await loadData();
    } catch (renameError) {
      setError(`Could not rename request: ${renameError.message}`);
    }
  }

  async function deleteRequest(request) {
    if (!window.confirm(`Delete "${request.name || "this request"}"?`)) {
      return;
    }

    setBusyId(request.id);
    setError("");

    try {
      await callApi(`/api/saved-requests/${request.id}`, {
        method: "DELETE",
      });
      await loadData();
    } catch (deleteError) {
      setError(`Could not delete request: ${deleteError.message}`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="collections-page">
      <header className="collections-header">
        <h1>My Collections</h1>
        <p>Manage and organize your saved API requests.</p>
        <div className="collections-header-actions">
          <label className="collections-runner-environment">
            Runner environment
            <select
              value={runnerEnvironmentId}
              onChange={(event) => setRunnerEnvironmentId(event.target.value)}
              aria-label="Collection runner environment"
            >
              <option value="">No environment</option>
              {environments.map((environment) => (
                <option key={environment.id} value={environment.id}>
                  {environment.name}
                </option>
              ))}
            </select>
          </label>
          <label className="collections-import-button">
            {importing ? "Importing..." : "Import"}
            <input
              type="file"
              accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml"
              onChange={importCollectionFile}
              disabled={importing}
            />
          </label>
          <button
            type="button"
            className="collections-export-button"
            onClick={exportPostmanCollection}
            disabled={requests.length === 0}
          >
            Export Postman
          </button>
          <button
            type="button"
            className="collections-export-button"
            onClick={() => exportOpenApi("json")}
            disabled={requests.length === 0}
          >
            OpenAPI JSON
          </button>
          <button
            type="button"
            className="collections-export-button"
            onClick={() => exportOpenApi("yaml")}
            disabled={requests.length === 0}
          >
            OpenAPI YAML
          </button>
        </div>
      </header>

      {error && <p className="collections-message" role="alert">{error}</p>}

      {loading ? (
        <p className="collections-loading" role="status">Loading collections...</p>
      ) : (
        <>
          {requests.length === 0 && collections.length === 0 ? (
            <section className="collections-empty" aria-live="polite">
              <h2>No saved requests yet.</h2>
              <p>Save a request from the API Testing page to see it here.</p>
            </section>
          ) : (
            <section className="collections-panel" aria-label="Saved API requests">
              <div className="collections-panel-heading">
                <h2>Saved requests</h2>
                <span>
                  {requests.length} {requests.length === 1 ? "request" : "requests"}
                </span>
              </div>
              <div className="collection-columns" aria-hidden="true">
                <span>Method</span>
                <span>Request name</span>
                <span>URL</span>
                <span />
              </div>
              {collections.map((collection) => {
                const items = requests.filter(
                  (request) =>
                    (request.collection?.trim() || "Default") === collection.name,
                );

                return (
                  <section
                    className="collection-group"
                    key={collection.id}
                    aria-label={collection.name}
                  >
                    <div className="collection-group-heading">
                      <h3 className="collection-group-title">{collection.name}</h3>
                      <button
                        type="button"
                        className="collection-run-button"
                        onClick={() => runCollection(collection.name)}
                        disabled={runningCollection === collection.name}
                      >
                        {runningCollection === collection.name
                          ? "Running..."
                          : "Run Collection"}
                      </button>
                    </div>
                    {items.length === 0 ? (
                      <p className="collection-empty">No saved requests in this collection.</p>
                    ) : (
                      <div className="collections-list">
                        {items.map((request, index) => {
                          const method = request.method || "GET";
                          const methodClass = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(method)
                            ? method.toLowerCase()
                            : "other";

                          return (
                            <article className="collection-item" key={request.id ?? index}>
                              <span className={`collection-method collection-method-${methodClass}`}>
                                {method}
                              </span>
                              <h3>{request.name || `Request ${index + 1}`}</h3>
                              <p className="collection-url">{request.url || "No URL available"}</p>
                              <div className="collection-actions">
                                <button
                                  className="collection-open-button"
                                  type="button"
                                  onClick={() => navigate("/api-testing", { state: { request } })}
                                >
                                  Edit
                                </button>
                                <button
                                  className="collection-open-button"
                                  type="button"
                                  onClick={() => renameRequest(request)}
                                >
                                  Rename
                                </button>
                                <button
                                  className="collection-open-button"
                                  type="button"
                                  onClick={() => duplicateRequest(request)}
                                >
                                  Duplicate
                                </button>
                                <button
                                  className="collection-delete-button"
                                  type="button"
                                  onClick={() => deleteRequest(request)}
                                  disabled={busyId === request.id}
                                >
                                  Delete
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </section>
          )}
        </>
      )}
    </main>
  );
}

export default Collections;
