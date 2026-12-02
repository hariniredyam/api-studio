import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { apiFetch, readApiResponse } from "../api.js";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const INITIAL_BODY = '{\n  \n}';

function parseObject(value, label) {
  let parsed;

  try {
    parsed = JSON.parse(value || "{}");
  } catch {
    throw new Error(`${label} must be valid JSON.`);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }

  return parsed;
}

function parseQueryParameters(value) {
  const parsed = parseObject(value, "Query parameters");

  for (const [key, item] of Object.entries(parsed)) {
    if (item === null || typeof item === "object") {
      throw new Error(
        `Query parameter "${key}" must be a string, number, or boolean.`,
      );
    }
  }

  return parsed;
}

function formatBody(body) {
  if (body == null) return "";

  if (typeof body === "string") {
    return body;
  }

  return JSON.stringify(body, null, 2);
}

function formatSavedRequest(request) {
  return {
    ...request,
    id: request.id,
    name: request.name || "",
    collection: request.collection || "Default",
    folderPath: request.folderPath || request.folder_path || "",
    bodyType: request.bodyType || request.body_type || "json",
    bodyData: request.bodyData || request.body_data || {},
    authorization: request.authorization || {},
    preRequestScript: request.preRequestScript || request.pre_request_script || "",
    testScript: request.testScript || request.test_script || "",
    tests: request.tests || [],
    method: request.method || "GET",
    url: request.url || "",
    headersText:
      request.headersText ||
      JSON.stringify(request.headers || {}, null, 2),
    queryText:
      request.queryText ||
      JSON.stringify(
        request.query_params || request.queryParams || {},
        null,
        2,
      ),
    bodyText:
      request.bodyText !== undefined
        ? request.bodyText
        : formatBody(request.body),
  };
}

function getObjectKeyCount(value) {
  try {
    const parsed = JSON.parse(value || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? Object.keys(parsed).length
      : 0;
  } catch {
    return 0;
  }
}

function formatResponseBody(value, view) {
  if (typeof value === "string") {
    if (view === "pretty") {
      try {
        return JSON.stringify(JSON.parse(value), null, 2);
      } catch {
        return value;
      }
    }
    return value;
  }

  return view === "raw"
    ? JSON.stringify(value)
    : JSON.stringify(value, null, 2);
}

function renderHighlightedJson(value) {
  const text = formatResponseBody(value, "pretty");
  const tokenPattern =
    /("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b|[{}[\],:])/g;
  const tokens = [];
  let lastIndex = 0;
  let match;

  while ((match = tokenPattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    let tokenClass = "json-punctuation";
    if (token.startsWith('"')) {
      tokenClass = text.slice(tokenPattern.lastIndex).trimStart().startsWith(":")
        ? "json-key"
        : "json-string";
    } else if (/^(true|false|null)$/.test(token)) {
      tokenClass = "json-literal";
    } else if (/^-?\d/.test(token)) {
      tokenClass = "json-number";
    }

    tokens.push(<span className={tokenClass} key={`${match.index}-${token}`}>{token}</span>);
    lastIndex = tokenPattern.lastIndex;
  }

  if (lastIndex < text.length) tokens.push(text.slice(lastIndex));
  return tokens;
}

function ApiTesting() {
  const location = useLocation();
  const navigate = useNavigate();
  const routeRequest = location.state?.request;

  const [method, setMethod] = useState(
    METHODS.includes(routeRequest?.method) ? routeRequest.method : "GET",
  );
  const [url, setUrl] = useState(routeRequest?.url || "");
  const [headersText, setHeadersText] = useState(
    routeRequest?.headersText || "{}",
  );
  const [queryText, setQueryText] = useState(
    routeRequest?.queryText || "{}",
  );
  const [bodyText, setBodyText] = useState(
    routeRequest?.bodyText || INITIAL_BODY,
  );
  const [bodyType, setBodyType] = useState(
    routeRequest?.bodyType || "json",
  );
  const [bodyData, setBodyData] = useState(
    routeRequest?.bodyData || {},
  );
  const [authorization, setAuthorization] = useState(
    routeRequest?.authorization || {},
  );
  const [preRequestScript, setPreRequestScript] = useState(
    routeRequest?.preRequestScript || "",
  );
  const [testScript, setTestScript] = useState(
    routeRequest?.testScript || "",
  );
  const [tests, setTests] = useState(routeRequest?.tests || []);
  const [folderPath, setFolderPath] = useState(routeRequest?.folderPath || "");

  const [requestName, setRequestName] = useState(
    routeRequest?.name || "",
  );
  const [collectionName, setCollectionName] = useState(
    routeRequest?.collection || "Default",
  );
  const [activeSavedId, setActiveSavedId] = useState(
    routeRequest?.id || "",
  );

  const [response, setResponse] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [savedRequests, setSavedRequests] = useState([]);
  const [history, setHistory] = useState([]);
  const [environments, setEnvironments] = useState([]);
  const [activeEnvironmentId, setActiveEnvironmentId] = useState("");
  const [activeRequestTab, setActiveRequestTab] = useState("Params");
  const [activeResponseTab, setActiveResponseTab] = useState("Body");
  const [responseView, setResponseView] = useState("pretty");
  const [sidebarSection, setSidebarSection] = useState("Collections");
  const [collections, setCollections] = useState([]);
  const [requestTabs, setRequestTabs] = useState([
    { id: "tab-1", name: "Untitled Request", method: "GET" },
  ]);
  const [activeTabId, setActiveTabId] = useState("tab-1");
  const requestSnapshots = useRef({});

  requestSnapshots.current[activeTabId] = {
    method,
    url,
    headersText,
    queryText,
    bodyText,
    bodyType,
    bodyData,
    authorization,
    preRequestScript,
    testScript,
    tests,
    folderPath,
    requestName,
    collectionName,
    activeSavedId,
    response,
  };

  // Load saved requests from PostgreSQL through the backend.
  async function loadSavedRequests() {
    try {
      const result = await apiFetch("/api/saved-requests");
      const payload = await readApiResponse(result);

      if (!result.ok || !payload.success) {
        throw new Error(payload.message || "Could not load saved requests.");
      }

      setSavedRequests((payload.requests || []).map(formatSavedRequest));
    } catch (loadError) {
      setError(`Could not load saved requests: ${loadError.message}`);
    }
  }

  useEffect(() => {
    loadSavedRequests();
  }, []);

  useEffect(() => {
    let active = true;

    async function loadCollections() {
      try {
        const result = await apiFetch("/api/collections");
        const payload = await readApiResponse(result);
        if (!result.ok || !payload.success) {
          throw new Error(payload.message || "Could not load collections.");
        }
        if (active) {
          setCollections((payload.collections || []).map((collection) => collection.name));
        }
      } catch (loadError) {
        if (active) setError(`Could not load collections: ${loadError.message}`);
      }
    }

    loadCollections();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    async function loadEnvironments() {
      try {
        const result = await apiFetch("/api/environments");
        const payload = await readApiResponse(result);
        if (result.ok && payload.success) {
          setEnvironments(payload.environments || []);
        }
      } catch {
        setEnvironments([]);
      }
    }

    loadEnvironments();
  }, []);

  useEffect(() => {
    async function loadHistory() {
      try {
        const result = await apiFetch("/api/request-history");
        const payload = await readApiResponse(result);

        if (result.ok && payload.success) {
          setHistory(payload.history || []);
        }
      } catch {
        setHistory([]);
      }
    }

    loadHistory();
  }, []);

  useEffect(() => {
    setRequestTabs((current) =>
      current.map((tab) =>
        tab.id === activeTabId
          ? {
              ...tab,
              method,
              name: requestName || "Untitled Request",
            }
          : tab,
      ),
    );
  }, [method, requestName, activeTabId]);

  function loadRequest(request) {
    setMethod(METHODS.includes(request.method) ? request.method : "GET");
    setUrl(request.url || "");
    setHeadersText(request.headersText || "{}");
    setQueryText(request.queryText || "{}");
    setBodyText(request.bodyText || "");
    setBodyType(request.bodyType || "json");
    setBodyData(request.bodyData || {});
    setAuthorization(request.authorization || {});
    setPreRequestScript(request.preRequestScript || "");
    setTestScript(request.testScript || "");
    setTests(request.tests || []);
    setFolderPath(request.folderPath || "");
    setRequestName(request.name || "");
    setCollectionName(request.collection || "Default");
    setActiveSavedId(request.id || "");
    setError("");
    setNotice("");
    setResponse(null);
  }

  async function sendRequest(event) {
    event.preventDefault();

    setError("");
    setNotice("");
    setResponse(null);

    let requestUrl;
    let headers;
    let query;
    let body;

    try {
      const activeEnvironment = environments.find(
        (item) => String(item.id) === String(activeEnvironmentId),
      );
      const variables = activeEnvironment?.variables || {};
      const resolvedUrl = url.trim().replace(
        /\{\{\s*([^{}]+?)\s*\}\}/g,
        (match, key) =>
          Object.prototype.hasOwnProperty.call(variables, key.trim())
            ? String(variables[key.trim()])
            : match,
      );
      if (resolvedUrl.includes("{{")) {
        requestUrl = { toString: () => url.trim() };
      } else {
        requestUrl = new URL(resolvedUrl);
        if (!["http:", "https:"].includes(requestUrl.protocol)) {
          throw new Error("URL must use HTTP or HTTPS.");
        }
      }

      headers = parseObject(headersText, "Headers");
      query = parseQueryParameters(queryText);

      if (bodyType === "json" && ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(method) && bodyText.trim()) {
        try {
          body = JSON.parse(bodyText);
        } catch {
          throw new Error("Request body must contain valid JSON.");
        }
      } else if (
        ["text", "xml"].includes(bodyType) &&
        ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(method)
      ) {
        body = bodyText;
      }
    } catch (validationError) {
      setError(validationError.message);
      return;
    }

    setLoading(true);

    try {
      const activeEnvironment = environments.find(
        (item) => String(item.id) === String(activeEnvironmentId),
      );
      const result = await apiFetch("/api/requests/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          method,
          url: url.trim(),
          headers,
          query,
          body,
          bodyType,
          formData: bodyType === "form-data" ? bodyData : undefined,
          urlEncoded: bodyType === "urlencoded" ? bodyData : undefined,
          rawText: ["text", "xml"].includes(bodyType) ? bodyText : undefined,
          environment: activeEnvironment?.variables || {},
          assertions: tests,
          authorization,
        }),
      });

      const payload = await readApiResponse(result);

      if (!result.ok || !payload.success) {
        throw new Error(payload.message || "Backend request failed.");
      }

      const responseHeaders = payload.headers || {};
      const responseBody = payload.body;

      setResponse({
        status: payload.status,
        statusText: payload.statusText || "",
        responseTimeMs: payload.responseTimeMs,
        responseSize: payload.responseSize,
        headers: responseHeaders,
        cookies: payload.cookies || [],
        testResults: payload.testResults || [],
        rawBody: payload.rawBody || "",
        data: responseBody,
      });

      // The backend saves request execution history in PostgreSQL.
      setNotice("Request completed through the backend.");
      try {
        const historyResponse = await apiFetch("/api/request-history");
        const historyPayload = await readApiResponse(historyResponse);
        if (!historyResponse.ok || !historyPayload.success) {
          throw new Error(historyPayload.message || "Could not reload request history.");
        }
        setHistory(historyPayload.history || []);
      } catch (historyError) {
        setError(`Request completed, but history could not be refreshed: ${historyError.message}`);
      }

      // Update the selected saved request if it already exists in PostgreSQL.
      if (activeSavedId) {
        const existing = savedRequests.find(
          (item) => String(item.id) === String(activeSavedId),
        );

        if (existing) {
          await saveRequest(null, true, {
            status: payload.status,
            statusText: payload.statusText || "",
            responseTimeMs: payload.responseTimeMs,
            headers: responseHeaders,
            body: responseBody,
          });
        }
      }
    } catch (requestError) {
      setError(`Request failed: ${requestError.message}`);
    } finally {
      setLoading(false);
    }
  }

  // Save a new request or update an existing PostgreSQL record.
  async function saveRequest(
    event,
    silent = false,
    exampleResponse = response
      ? {
          status: response.status,
          statusText: response.statusText,
          responseTimeMs: response.responseTimeMs,
          headers: response.headers,
          body: response.data,
        }
      : null,
  ) {
    if (event) {
      event.preventDefault();
    }

    setError("");

    if (!url.trim() || !requestName.trim()) {
      setError("Enter a request URL and a request name before saving.");
      return;
    }

    let requestUrl;
    let headers;
    let query;

    try {
      const activeEnvironment = environments.find(
        (item) => String(item.id) === String(activeEnvironmentId),
      );
      const variables = activeEnvironment?.variables || {};
      const resolvedUrl = url.trim().replace(
        /\{\{\s*([^{}]+?)\s*\}\}/g,
        (match, key) =>
          Object.prototype.hasOwnProperty.call(variables, key.trim())
            ? String(variables[key.trim()])
            : match,
      );
      if (resolvedUrl.includes("{{")) {
        requestUrl = { toString: () => url.trim() };
      } else {
        requestUrl = new URL(resolvedUrl);
        if (!["http:", "https:"].includes(requestUrl.protocol)) {
          throw new Error("URL must use HTTP or HTTPS.");
        }
      }

      headers = parseObject(headersText, "Headers");
      query = parseQueryParameters(queryText);

      if (bodyType === "json" && ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(method) && bodyText.trim()) {
        JSON.parse(bodyText);
      }
    } catch (saveError) {
      setError(saveError.message || "Check your request details.");
      return;
    }

    const requestData = {
      name: requestName.trim(),
      collection: collectionName.trim() || "Default",
      method,
      url: url.trim(),
      headersText: JSON.stringify(headers, null, 2),
      queryText: JSON.stringify(query, null, 2),
      bodyText,
      folderPath,
      bodyType,
      bodyData,
      authorization,
      preRequestScript,
      testScript,
      tests,
      ...(exampleResponse ? { exampleResponse } : {}),
    };

    setSaving(true);

    try {
      const isUpdate = Boolean(activeSavedId);

      const endpoint = isUpdate
        ? `/api/saved-requests/${activeSavedId}`
        : "/api/saved-requests";

      const result = await apiFetch(endpoint, {
        method: isUpdate ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestData),
      });

      const payload = await readApiResponse(result);

      if (!result.ok || !payload.success) {
        throw new Error(payload.message || "Could not save the request.");
      }

      const saved = formatSavedRequest(payload.request);

      setSavedRequests((current) => {
        if (isUpdate) {
          return current.map((item) =>
            String(item.id) === String(saved.id) ? saved : item,
          );
        }

        return [saved, ...current];
      });

      setActiveSavedId(saved.id);
      setCollections((current) =>
        current.includes(saved.collection) ? current : [...current, saved.collection],
      );

      if (!silent) {
        setNotice(
          isUpdate
            ? `Updated "${saved.name}" in PostgreSQL.`
            : `Saved "${saved.name}" to PostgreSQL.`,
        );
      }
    } catch (saveError) {
      setError(saveError.message || "Could not save this request.");
    } finally {
      setSaving(false);
    }
  }

  async function createCollection() {
    const name = window.prompt("Collection name");
    if (!name?.trim()) return;

    try {
      const result = await apiFetch("/api/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      const payload = await readApiResponse(result);
      if (!result.ok || !payload.success) throw new Error(payload.message);
      setCollectionName(payload.collection.name);
      setCollections((current) =>
        current.includes(payload.collection.name)
          ? current
          : [...current, payload.collection.name],
      );
      setNotice(`Created collection "${payload.collection.name}".`);
    } catch (createError) {
      setError(createError.message);
    }
  }

  function createFolder() {
    const path = window.prompt(
      "Folder path (use / for nested folders)",
      folderPath || "New Folder",
    );
    if (path == null) return;
    setFolderPath(path.split("/").map((part) => part.trim()).filter(Boolean).join("/"));
  }

  async function createEnvironment() {
    const name = window.prompt("Environment name");
    if (!name?.trim()) return;
    const variablesText = window.prompt("Variables as JSON", "{}");
    let variables;
    try {
      variables = JSON.parse(variablesText || "{}");
      if (!variables || typeof variables !== "object" || Array.isArray(variables)) {
        throw new Error("Variables must be a JSON object.");
      }
    } catch (variablesError) {
      setError(variablesError.message);
      return;
    }

    try {
      const result = await apiFetch("/api/environments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), variables }),
      });
      const payload = await readApiResponse(result);
      if (!result.ok || !payload.success) throw new Error(payload.message);
      setEnvironments((current) => [...current, payload.environment]);
      setActiveEnvironmentId(String(payload.environment.id));
      setNotice(`Created environment "${payload.environment.name}".`);
    } catch (createError) {
      setError(createError.message);
    }
  }

  function createRequestTab() {
    const id = `tab-${Date.now()}`;
    requestSnapshots.current[id] = {
      method: "GET",
      url: "",
      headersText: "{}",
      queryText: "{}",
      bodyText: INITIAL_BODY,
      bodyType: "json",
      bodyData: {},
      authorization: {},
      preRequestScript: "",
      testScript: "",
      tests: [],
      folderPath: "",
      requestName: "",
      collectionName: "Default",
      activeSavedId: "",
      response: null,
    };
    setRequestTabs((current) => [
      ...current,
      { id, name: "Untitled Request", method: "GET" },
    ]);
    setActiveTabId(id);
    setMethod("GET");
    setUrl("");
    setHeadersText("{}");
    setQueryText("{}");
    setBodyText(INITIAL_BODY);
    setBodyType("json");
    setBodyData({});
    setAuthorization({});
    setPreRequestScript("");
    setTestScript("");
    setTests([]);
    setFolderPath("");
    setRequestName("");
    setCollectionName("Default");
    setActiveSavedId("");
    setResponse(null);
    setError("");
    setNotice("");
  }

  function switchRequestTab(targetId) {
    if (targetId === activeTabId) return;
    const snapshot = requestSnapshots.current[targetId];
    if (!snapshot) return;

    setMethod(snapshot.method);
    setUrl(snapshot.url);
    setHeadersText(snapshot.headersText);
    setQueryText(snapshot.queryText);
    setBodyText(snapshot.bodyText);
    setBodyType(snapshot.bodyType);
    setBodyData(snapshot.bodyData);
    setAuthorization(snapshot.authorization);
    setPreRequestScript(snapshot.preRequestScript);
    setTestScript(snapshot.testScript);
    setTests(snapshot.tests);
    setFolderPath(snapshot.folderPath);
    setRequestName(snapshot.requestName);
    setCollectionName(snapshot.collectionName);
    setActiveSavedId(snapshot.activeSavedId);
    setResponse(snapshot.response);
    setError("");
    setNotice("");
    setActiveTabId(targetId);
  }

  function closeRequestTab(id) {
    if (requestTabs.length === 1) {
      createRequestTab();
      return;
    }
    const remaining = requestTabs.filter((tab) => tab.id !== id);
    delete requestSnapshots.current[id];
    setRequestTabs(remaining);
    if (activeTabId === id) {
      switchRequestTab(remaining[0].id);
    }
  }

  async function editEnvironment(environment) {
    setActiveEnvironmentId(String(environment.id));
    const variablesText = window.prompt(
      `Variables for "${environment.name}" as JSON`,
      JSON.stringify(environment.variables || {}, null, 2),
    );
    if (variablesText == null) return;

    try {
      const variables = JSON.parse(variablesText);
      if (!variables || typeof variables !== "object" || Array.isArray(variables)) {
        throw new Error("Variables must be a JSON object.");
      }
      const result = await apiFetch(`/api/environments/${environment.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: environment.name, variables }),
      });
      const payload = await readApiResponse(result);
      if (!result.ok || !payload.success) throw new Error(payload.message);
      setEnvironments((current) =>
        current.map((item) =>
          String(item.id) === String(environment.id) ? payload.environment : item,
        ),
      );
      setNotice(`Updated environment "${environment.name}".`);
    } catch (editError) {
      setError(editError.message);
    }
  }

  async function deleteEnvironment(environment) {
    if (!window.confirm(`Delete environment "${environment.name}"?`)) return;

    try {
      const result = await apiFetch(`/api/environments/${environment.id}`, {
        method: "DELETE",
      });
      const payload = await readApiResponse(result);
      if (!result.ok || !payload.success) throw new Error(payload.message);
      setEnvironments((current) =>
        current.filter((item) => String(item.id) !== String(environment.id)),
      );
      if (String(environment.id) === String(activeEnvironmentId)) {
        setActiveEnvironmentId("");
      }
      setNotice(`Deleted environment "${environment.name}".`);
    } catch (deleteError) {
      setError(deleteError.message);
    }
  }

  // Delete a saved request from PostgreSQL.
  async function deleteSavedRequest(id) {
    setError("");
    setNotice("");

    try {
      const result = await apiFetch(`/api/saved-requests/${id}`, {
        method: "DELETE",
      });

      const payload = await readApiResponse(result);

      if (!result.ok || !payload.success) {
        throw new Error(payload.message || "Could not delete the request.");
      }

      setSavedRequests((current) =>
        current.filter((item) => String(item.id) !== String(id)),
      );

      if (String(id) === String(activeSavedId)) {
        setActiveSavedId("");
      }

      setNotice("Request deleted from PostgreSQL.");
    } catch (deleteError) {
      setError(deleteError.message || "Could not delete the request.");
    }
  }

  function showHistoryEntry(entry) {
    loadRequest(entry.request);

    setResponse({
      status: entry.status,
      statusText: "",
      responseTimeMs: entry.responseTimeMs,
      headers: entry.responseHeaders || {},
      cookies: [],
      responseSize: null,
      rawBody:
        typeof entry.responseBody === "string"
          ? entry.responseBody
          : JSON.stringify(entry.responseBody ?? null, null, 2),
      data: entry.responseBody,
    });
  }

  return (
    <main className="studio-workspace">
      <aside className="studio-sidebar">
        <div className="studio-sidebar-tabs" role="tablist">
          <button
            type="button"
            className={sidebarSection === "Collections" ? "active" : ""}
            onClick={() => setSidebarSection("Collections")}
          >
            Collections
          </button>
          <button
            type="button"
            className={sidebarSection === "History" ? "active" : ""}
            onClick={() => setSidebarSection("History")}
          >
            History
          </button>
          <button
            type="button"
            className={sidebarSection === "Environments" ? "active" : ""}
            onClick={() => setSidebarSection("Environments")}
          >
            Environments
          </button>
          <button
            type="button"
            className={location.pathname === "/documentation" ? "active" : ""}
            onClick={() => navigate("/documentation")}
          >
            APIs
          </button>
        </div>

        <div className="studio-sidebar-heading">
          <strong>{sidebarSection}</strong>
          {sidebarSection === "Collections" && (
            <>
              <button type="button" aria-label="New folder" title="New nested folder" onClick={createFolder}>▱</button>
              <button type="button" aria-label="New collection" title="New collection" onClick={createCollection}>+</button>
            </>
          )}
          {sidebarSection === "Environments" && (
            <button type="button" aria-label="New environment" title="New environment" onClick={createEnvironment}>+</button>
          )}
        </div>

        {sidebarSection === "Collections" ? (
          <div className="studio-sidebar-list">
            {collections.length === 0 ? (
              <p className="studio-empty-small">Save a request to create a collection.</p>
            ) : (
              collections.map((collection) => (
                <section className="studio-collection" key={collection}>
                  <div className="studio-collection-name">
                    <span aria-hidden="true">›</span>
                    <strong>{collection}</strong>
                  </div>
                  {savedRequests
                    .filter((item) => (item.collection || "Default") === collection)
                    .map((item) => (
                      <div key={item.id}>
                        {item.folderPath && (
                          <div className="studio-folder-label">
                            <span aria-hidden="true">›</span>
                            {item.folderPath}
                          </div>
                        )}
                        <div className="studio-request-item">
                        <button
                          type="button"
                          className="studio-request-load"
                          onClick={() => loadRequest(item)}
                        >
                          <span className={`studio-method studio-method-${item.method.toLowerCase()}`}>{item.method}</span>
                          <span>{item.name}</span>
                        </button>
                        <button
                          type="button"
                          className="studio-request-delete"
                          onClick={() => deleteSavedRequest(item.id)}
                          aria-label={`Delete ${item.name}`}
                        >
                          ×
                        </button>
                        </div>
                      </div>
                    ))}
                </section>
              ))
            )}
          </div>
        ) : sidebarSection === "History" ? (
          <div className="studio-sidebar-list">
            {history.length === 0 ? (
              <p className="studio-empty-small">No request history yet.</p>
            ) : (
              history.map((entry) => (
                <button
                  type="button"
                  className="studio-history-item"
                  key={entry.id}
                  onClick={() => showHistoryEntry(entry)}
                >
                  <span className={`studio-method studio-method-${(entry.request?.method || "get").toLowerCase()}`}>
                    {entry.request?.method || "GET"}
                  </span>
                  <span className="studio-history-url">{entry.request?.url}</span>
                  <small>{entry.status || "No status"} · {entry.responseTimeMs ?? "—"} ms</small>
                </button>
              ))
            )}
          </div>
        ) : sidebarSection === "Environments" ? (
          <div className="studio-sidebar-list">
            {environments.length === 0 ? (
              <p className="studio-empty-small">No environments. Use the Environment API or create one with the backend route.</p>
            ) : (
              environments.map((environment) => (
                <div className="studio-environment-item" key={environment.id}>
                  <button
                    type="button"
                    className="studio-history-item"
                    onClick={() => editEnvironment(environment)}
                  >
                    <span aria-hidden="true">{"{ }"}</span>
                    <span className="studio-history-url">{environment.name}</span>
                    <small>{Object.keys(environment.variables || {}).length} variables · edit</small>
                  </button>
                  <button
                    type="button"
                    className="studio-environment-delete"
                    onClick={() => deleteEnvironment(environment)}
                    aria-label={`Delete ${environment.name}`}
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>
        ) : null}
      </aside>

      <section className="studio-main" aria-label="Request workspace">
        <div className="studio-tabbar">
          {requestTabs.map((tab) => (
            <button
              type="button"
              className={`studio-tab ${activeTabId === tab.id ? "active" : ""}`}
              key={tab.id}
              onClick={() => switchRequestTab(tab.id)}
            >
              <span className={`studio-method studio-method-${(tab.method || "GET").toLowerCase()}`}>
                {activeTabId === tab.id ? method : tab.method}
              </span>
              <span>{activeTabId === tab.id ? (requestName || tab.name) : tab.name}</span>
              <span
                className="studio-tab-close"
                role="button"
                aria-label="Close tab"
                onClick={(event) => {
                  event.stopPropagation();
                  closeRequestTab(tab.id);
                }}
              >
                ×
              </span>
            </button>
          ))}
          <button
            type="button"
            className="studio-new-tab"
            onClick={createRequestTab}
            aria-label="New request"
          >
            +
          </button>
        </div>

        <form className="studio-request" onSubmit={sendRequest}>
          <div className="studio-request-meta">
            <input
              id="request-name"
              className="studio-request-name"
              placeholder="Request name"
              value={requestName}
              onChange={(event) => setRequestName(event.target.value)}
            />
            <input
              id="collection-name"
              className="studio-collection-name-input"
              placeholder="Collection"
              value={collectionName}
              onChange={(event) => setCollectionName(event.target.value)}
            />
            <input
              className="studio-folder-name-input"
              placeholder="Folder path"
              value={folderPath}
              onChange={(event) => setFolderPath(event.target.value)}
              aria-label="Folder path"
            />
          </div>

          <div className="studio-request-bar">
            <label className="sr-only" htmlFor="method">HTTP method</label>
            <select
              id="method"
              className={`studio-method-select studio-method-select-${method.toLowerCase()}`}
              value={method}
              onChange={(event) => setMethod(event.target.value)}
            >
              {METHODS.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>

            <label className="sr-only" htmlFor="url">Request URL</label>
            <input
              id="url"
              type="text"
              inputMode="url"
              className="studio-url"
              placeholder="Enter request URL"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              required
            />

            <select
              className="studio-environment-select"
              value={activeEnvironmentId}
              onChange={(event) => setActiveEnvironmentId(event.target.value)}
              aria-label="Active environment"
            >
              <option value="">No environment</option>
              {environments.map((environment) => (
                <option key={environment.id} value={environment.id}>
                  {environment.name}
                </option>
              ))}
            </select>

            <button type="submit" className="studio-send" disabled={loading}>
              {loading ? "Sending" : "Send"}
            </button>
            <button
              type="button"
              className="studio-save"
              onClick={() => saveRequest()}
              disabled={saving}
            >
              {saving ? "Saving" : "Save"}
            </button>
          </div>

          <div className="studio-request-tabs" role="tablist">
            {["Params", "Authorization", "Headers", "Body", "Pre-request", "Tests"].map((tab) => (
              <button
                type="button"
                role="tab"
                key={tab}
                className={activeRequestTab === tab ? "active" : ""}
                onClick={() => setActiveRequestTab(tab)}
              >
                {tab}
                {tab === "Headers" && <span>{getObjectKeyCount(headersText) || ""}</span>}
                {tab === "Params" && <span>{getObjectKeyCount(queryText) || ""}</span>}
              </button>
            ))}
          </div>

          <div className="studio-request-panel">
            {activeRequestTab === "Params" && (
              <div className="studio-code-panel">
                <div className="studio-panel-heading">
                  <strong>Query parameters</strong>
                  <span>JSON object</span>
                </div>
                <textarea
                  value={queryText}
                  onChange={(event) => setQueryText(event.target.value)}
                  rows="7"
                  spellCheck="false"
                  aria-label="Query parameters"
                />
              </div>
            )}

            {activeRequestTab === "Headers" && (
              <div className="studio-code-panel">
                <div className="studio-panel-heading">
                  <strong>Headers</strong>
                  <span>JSON object</span>
                </div>
                <textarea
                  value={headersText}
                  onChange={(event) => setHeadersText(event.target.value)}
                  rows="7"
                  spellCheck="false"
                  aria-label="Request headers"
                />
              </div>
            )}

            {activeRequestTab === "Authorization" && (
              <div className="studio-code-panel">
                <div className="studio-panel-heading">
                  <strong>Authorization</strong>
                  <span>Bearer or API key JSON</span>
                </div>
                <textarea
                  value={JSON.stringify(authorization, null, 2)}
                  onChange={(event) => {
                    try {
                      setAuthorization(JSON.parse(event.target.value || "{}"));
                    } catch {
                      // Keep the last valid authorization object while typing.
                    }
                  }}
                  rows="7"
                  spellCheck="false"
                  aria-label="Authorization configuration"
                />
              </div>
            )}

            {activeRequestTab === "Body" && (
              <div className="studio-code-panel">
                <div className="studio-panel-heading">
                  <strong>Request body</strong>
                  <select
                    className="studio-body-type"
                    value={bodyType}
                    onChange={(event) => setBodyType(event.target.value)}
                  >
                    <option value="none">None</option>
                    <option value="json">JSON</option>
                    <option value="xml">XML</option>
                    <option value="text">Raw text</option>
                    <option value="form-data">Form data</option>
                    <option value="urlencoded">URL-encoded</option>
                  </select>
                </div>
                {["POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(method) &&
                ["json", "xml", "text"].includes(bodyType) ? (
                  <textarea
                    value={bodyText}
                    onChange={(event) => setBodyText(event.target.value)}
                    rows="7"
                    spellCheck="false"
                    aria-label="Request body"
                  />
                ) : ["form-data", "urlencoded"].includes(bodyType) &&
                  ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(method) ? (
                  <textarea
                    value={JSON.stringify(bodyData, null, 2)}
                    onChange={(event) => {
                      try {
                        setBodyData(JSON.parse(event.target.value || "{}"));
                      } catch {
                        // Keep the last valid JSON object while typing.
                      }
                    }}
                    rows="7"
                    spellCheck="false"
                    aria-label={`${bodyType} fields`}
                  />
                ) : (
                  <p className="studio-empty-small">This HTTP method does not send a request body.</p>
                )}
              </div>
            )}

            {activeRequestTab === "Pre-request" && (
              <div className="studio-code-panel">
                <div className="studio-panel-heading">
                  <strong>Pre-request script</strong>
                  <span>Stored with request; not executed</span>
                </div>
                <textarea
                  value={preRequestScript}
                  onChange={(event) => setPreRequestScript(event.target.value)}
                  rows="7"
                  spellCheck="false"
                  aria-label="Pre-request script"
                />
              </div>
            )}

            {activeRequestTab === "Tests" && (
              <div className="studio-code-panel">
                <div className="studio-panel-heading">
                  <strong>Test assertions</strong>
                  <span>Assertions run; JavaScript is stored, not executed</span>
                </div>
                <textarea
                  value={JSON.stringify(tests, null, 2)}
                  onChange={(event) => {
                    try {
                      setTests(JSON.parse(event.target.value || "[]"));
                    } catch {
                      // Keep the last valid assertions array while typing.
                    }
                  }}
                  rows="7"
                  spellCheck="false"
                  aria-label="Test assertions"
                />
              </div>
            )}
          </div>
        </form>

        {error && <div className="studio-error" role="alert">{error}</div>}
        {notice && <div className="studio-notice" role="status">{notice}</div>}

        <section className="studio-response" aria-label="API response">
          <div className="studio-response-heading">
            <div className="studio-response-tabs" role="tablist">
              {["Body", "Headers", "Cookies", "Test Results"].map((tab) => (
                <button
                  type="button"
                  role="tab"
                  key={tab}
                  className={activeResponseTab === tab ? "active" : ""}
                  onClick={() => setActiveResponseTab(tab)}
                >
                  {tab}
                </button>
              ))}
            </div>
            {response && (
              <div className="studio-response-metrics">
                <span className={response.status >= 400 ? "status-error" : "status-ok"}>
                  Status: {response.status} {response.statusText}
                </span>
                <span>Time: {response.responseTimeMs} ms</span>
                <span>
                  Size: {response.responseSize == null
                    ? "—"
                    : `${response.responseSize} B`}
                </span>
              </div>
            )}
          </div>

          {response ? (
            activeResponseTab === "Body" ? (
              <>
                <div className="studio-response-view-tools" role="tablist" aria-label="Response body format">
                  {["Pretty", "Raw", "Preview"].map((view) => (
                    <button
                      type="button"
                      role="tab"
                      key={view}
                      className={responseView === view.toLowerCase() ? "active" : ""}
                      onClick={() => setResponseView(view.toLowerCase())}
                    >
                      {view}
                    </button>
                  ))}
                </div>
                {responseView === "preview" ? (
                  response.headers?.["content-type"]?.includes("text/html") &&
                  typeof response.data === "string" ? (
                    <iframe
                      className="studio-response-preview"
                      title="Response HTML preview"
                      sandbox=""
                      srcDoc={response.rawBody || response.data}
                    />
                  ) : (
                    <div className="studio-response-empty studio-preview-unavailable">
                      <strong>Preview is available for HTML responses</strong>
                      <p>Use Pretty or Raw to inspect this response body.</p>
                    </div>
                  )
                ) : (
                  <pre className="studio-response-code studio-response-body-code">
                    {responseView === "raw"
                      ? response.rawBody || formatResponseBody(response.data, "raw")
                      : typeof response.data === "string"
                        ? response.data
                        : renderHighlightedJson(response.data)}
                  </pre>
                )}
              </>
            ) : activeResponseTab === "Headers" ? (
              <pre className="studio-response-code">
                {JSON.stringify(response.headers, null, 2)}
              </pre>
            ) : activeResponseTab === "Cookies" ? (
              <pre className="studio-response-code">
                {JSON.stringify(response.cookies || [], null, 2)}
              </pre>
            ) : (
              <div className="studio-test-results">
                {(response.testResults || []).length === 0 ? (
                  <p>No assertions were configured for this request.</p>
                ) : response.testResults.map((result, index) => (
                  <div className={result.passed ? "passed" : "failed"} key={`${result.name}-${index}`}>
                    <span aria-hidden="true">{result.passed ? "✓" : "×"}</span>
                    <strong>{result.name}</strong>
                    <small>{result.passed ? "Passed" : `Failed · actual: ${result.actual ?? "not found"}`}</small>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="studio-response-empty">
              <strong>Send a request to view the response</strong>
              <p>Your status, headers, and response body will appear here.</p>
            </div>
          )}
        </section>
      </section>
    </main>
  );
}

export default ApiTesting;