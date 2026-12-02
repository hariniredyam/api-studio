const express = require("express");
const cors = require("cors");
const YAML = require("yaml");
const { settings, getMissingDatabaseSettings } = require("./dbSettings");
const { pool } = require("./db");
const { router: authRoutes, requireAuth } = require("./authentication");

const app = express();

const allowedOrigins = new Set([
  process.env.FRONTEND_URL,
  "https://api-studio-1.onrender.com",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
].filter(Boolean));

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Origin not allowed by CORS"));
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: "5mb" }));
app.use("/api/auth", authRoutes);

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    message: "API Studio backend is running",
  });
});

// Check backend status
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Backend is running!",
  });
});

// Check PostgreSQL connection
app.get("/api/db-health", async (req, res) => {
  const missingSettings = getMissingDatabaseSettings();

  if (missingSettings.length > 0) {
    return res.status(503).json({
      success: false,
      message: "Database settings are missing.",
      missingSettings,
    });
  }

  try {
    const result = await pool.query("SELECT NOW() AS current_time");

    res.json({
      success: true,
      message: "PostgreSQL connected successfully!",
      databaseTime: result.rows[0].current_time,
    });
  } catch (error) {
    console.error("Database error:", error.message);

    res.status(503).json({
      success: false,
      message: "Could not connect to PostgreSQL.",
    });
  }
});

async function executeApiRequest(method, targetUrl, headers, body) {
  const requestHeaders = { ...headers };
  const options = {
    method,
    headers: requestHeaders,
    signal: AbortSignal.timeout(30000),
  };

  if (!["GET", "HEAD"].includes(method) && body !== undefined && body !== null) {
    if (body instanceof URLSearchParams) {
      options.body = body;
    } else if (typeof body === "string" || body instanceof FormData) {
      options.body = body;
    } else {
      options.body = JSON.stringify(body);
    }

    if (
      !Object.keys(requestHeaders).some(
        (key) => key.toLowerCase() === "content-type"
      ) &&
      !(body instanceof URLSearchParams)
    ) {
      requestHeaders["Content-Type"] = "application/json";
    }
  }

  const startTime = Date.now();
  const response = await fetch(targetUrl, options);
  const responseTimeMs = Date.now() - startTime;
  const responseText = await response.text();
  let responseBody = responseText;

  try {
    responseBody = responseText ? JSON.parse(responseText) : null;
  } catch {
    // Keep the response as text if it is not JSON.
  }

  return {
    status: response.status,
    statusText: response.statusText,
    responseTimeMs,
    responseSize: Buffer.byteLength(responseText, "utf8"),
    headers: Object.fromEntries(response.headers.entries()),
    cookies: typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [],
    rawBody: responseText,
    body: responseBody,
  };
}

function parseExampleResponse(exampleResponse) {
  if (exampleResponse == null) return null;

  if (
    typeof exampleResponse !== "object" ||
    Array.isArray(exampleResponse) ||
    !Number.isInteger(exampleResponse.status) ||
    exampleResponse.status < 100 ||
    exampleResponse.status > 599 ||
    !exampleResponse.headers ||
    typeof exampleResponse.headers !== "object" ||
    Array.isArray(exampleResponse.headers)
  ) {
    throw new Error("Response example must contain a valid status and headers object.");
  }

  return {
    status: exampleResponse.status,
    statusText:
      typeof exampleResponse.statusText === "string"
        ? exampleResponse.statusText
        : "",
    responseTimeMs:
      Number.isFinite(exampleResponse.responseTimeMs) &&
      exampleResponse.responseTimeMs >= 0
        ? Math.round(exampleResponse.responseTimeMs)
        : null,
    headers: exampleResponse.headers,
    body: exampleResponse.body ?? null,
  };
}

function parseSavedBody(bodyText, bodyType = "json") {
  if (!bodyText?.trim() || bodyType === "none") return null;
  if (bodyType !== "json") return bodyText;
  return JSON.parse(bodyText);
}

function formatSavedRequest(item) {
  return {
    ...item,
    folderPath: item.folder_path || "",
    bodyType: item.body_type || "json",
    bodyData: item.body_data || null,
    authorization: item.authorization || {},
    preRequestScript: item.pre_request_script || "",
    testScript: item.test_script || "",
    tests: item.tests || [],
    headersText: JSON.stringify(item.headers || {}, null, 2),
    queryText: JSON.stringify(item.query_params || {}, null, 2),
    bodyText:
      item.body == null
        ? ""
        : typeof item.body === "string"
          ? item.body
          : JSON.stringify(item.body, null, 2),
    exampleResponse:
      item.example_status_code == null
        ? null
        : {
            status: item.example_status_code,
            statusText: item.example_status_text,
            responseTimeMs: item.example_response_time_ms,
            headers: item.example_response_headers || {},
            body: item.example_response_body,
            createdAt: item.example_created_at,
          },
  };
}

// Send an API request and save its history
app.post("/api/requests/send", requireAuth, async (req, res) => {
  const {
    method,
    url,
    headers,
    query,
    body,
    bodyType = "json",
    formData,
    urlEncoded,
    rawText,
    environment,
    assertions = [],
    authorization = {},
  } = req.body || {};

  const allowedMethods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

  if (!allowedMethods.includes(method)) {
    return res.status(400).json({
      success: false,
      message: "Invalid HTTP method.",
    });
  }

  let targetUrl;

  try {
    if (typeof url !== "string" || !url.trim()) {
      throw new Error("URL is required");
    }
    targetUrl = url.includes("{{")
      ? null
      : new URL(url);
  } catch {
    return res.status(400).json({
      success: false,
      message: "Enter a valid HTTP or HTTPS URL.",
    });
  }

  if (
    !headers ||
    typeof headers !== "object" ||
    Array.isArray(headers) ||
    !query ||
    typeof query !== "object" ||
    Array.isArray(query)
  ) {
    return res.status(400).json({
      success: false,
      message: "Headers and query parameters must be JSON objects.",
    });
  }

  try {
    const variables =
      environment && typeof environment === "object"
        ? environment
        : {};

    function resolveVariables(value) {
      if (typeof value !== "string") return value;
      return value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (match, key) =>
        Object.prototype.hasOwnProperty.call(variables, key.trim())
          ? String(variables[key.trim()])
          : match
      );
    }

    function resolveData(value) {
      if (typeof value === "string") return resolveVariables(value);
      if (Array.isArray(value)) return value.map(resolveData);
      if (value && typeof value === "object") {
        return Object.fromEntries(
          Object.entries(value).map(([key, item]) => [
            resolveVariables(key),
            resolveData(item),
          ])
        );
      }
      return value;
    }

    const interpolatedUrl = resolveVariables(url.trim());
    if (interpolatedUrl.includes("{{")) {
      const missingVariable = interpolatedUrl.match(/\{\{\s*([^{}]+?)\s*\}\}/)?.[1];
      return res.status(400).json({
        success: false,
        message: `Environment variable "${missingVariable || "unknown"}" is not defined.`,
      });
    }
    targetUrl = new URL(interpolatedUrl);
    if (!["http:", "https:"].includes(targetUrl.protocol)) {
      throw new Error("Invalid URL protocol");
    }
    Object.entries(query).forEach(([key, value]) => {
      targetUrl.searchParams.set(resolveVariables(key), String(resolveVariables(value)));
    });

    const resolvedHeaders = Object.fromEntries(
      Object.entries(headers).map(([key, value]) => [
        resolveVariables(key),
        resolveVariables(value),
      ])
    );

    if (authorization?.type === "bearer" && authorization.token) {
      resolvedHeaders.Authorization = `Bearer ${resolveVariables(String(authorization.token))}`;
    } else if (authorization?.type === "apiKey" && authorization.key) {
      resolvedHeaders[resolveVariables(String(authorization.key))] =
        resolveVariables(String(authorization.value || ""));
    }

    let requestBody = body;
    if (bodyType === "text") {
      requestBody = resolveVariables(rawText ?? body ?? "");
    } else if (bodyType === "urlencoded") {
      requestBody = new URLSearchParams();
      Object.entries(urlEncoded || {}).forEach(([key, value]) => {
        requestBody.append(resolveVariables(key), String(resolveVariables(value)));
      });
      resolvedHeaders["Content-Type"] =
        resolvedHeaders["Content-Type"] || "application/x-www-form-urlencoded";
    } else if (bodyType === "form-data") {
      requestBody = new FormData();
      Object.entries(formData || {}).forEach(([key, value]) => {
        requestBody.append(resolveVariables(key), String(resolveVariables(value)));
      });
      for (const key of Object.keys(resolvedHeaders)) {
        if (key.toLowerCase() === "content-type") delete resolvedHeaders[key];
      }
    } else if (bodyType === "xml") {
      requestBody = resolveVariables(rawText ?? body ?? "");
      resolvedHeaders["Content-Type"] =
        resolvedHeaders["Content-Type"] || "application/xml";
    } else if (bodyType === "json" && body !== undefined) {
      requestBody = resolveData(
        typeof body === "string"
          ? JSON.parse(resolveVariables(body))
          : body
      );
    }

    const result = await executeApiRequest(method, targetUrl, resolvedHeaders, requestBody);

    const testResults = Array.isArray(assertions)
      ? assertions.map((assertion) => {
          let passed = false;
          const source = assertion.source || "status";
          let actual;

          if (source === "status") {
            actual = result.status;
            passed = actual === Number(assertion.value);
          } else if (source === "response_time") {
            actual = result.responseTimeMs;
            passed = actual < Number(assertion.value);
          } else if (source === "body_contains") {
            actual =
              typeof result.body === "string"
                ? result.body
                : JSON.stringify(result.body);
            passed = actual.includes(String(assertion.value));
          } else if (source === "header") {
            actual = result.headers[String(assertion.name || "").toLowerCase()];
            passed =
              actual != null &&
              String(actual).includes(String(assertion.value));
          }

          return {
            name: assertion.name || `${source} assertion`,
            passed,
            actual,
          };
        })
      : [];

    // Store request history in PostgreSQL
    await pool.query(
      `INSERT INTO public.request_history
       (method, url, status_code, response_time_ms, created_at,
        request_headers, query_params, request_body, response_headers,
        response_body, user_id)
       VALUES ($1, $2, $3, $4, NOW(), $5::jsonb, $6::jsonb, $7::jsonb,
               $8::jsonb, $9::jsonb, $10)`,
      [
        method,
        targetUrl.toString(),
        result.status,
        result.responseTimeMs,
        JSON.stringify(resolvedHeaders),
        JSON.stringify(query),
        requestBody === undefined ? null : JSON.stringify(
          typeof requestBody === "string" || requestBody instanceof URLSearchParams
            ? String(requestBody)
            : requestBody
        ),
        JSON.stringify(result.headers),
        JSON.stringify(result.body),
        req.user.id,
      ]
    );

    res.json({
      success: true,
      ...result,
      testResults,
    });
  } catch (error) {
    console.error("API request error:", error.message);

    res.status(502).json({
      success: false,
      message:
        error.name === "TimeoutError"
          ? "The API request timed out."
          : "The request failed. Check the API URL and database connection.",
    });
  }
});

// Get request execution history
app.get("/api/request-history", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, method, url, status_code, response_time_ms, created_at,
              request_headers, query_params, request_body,
              response_headers, response_body
       FROM public.request_history
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC`,
      [req.user.id]
    );

    res.json({
      success: true,
      history: result.rows.map((item) => ({
        id: item.id,
        request: {
          method: item.method,
          url: item.url,
          headers: item.request_headers || {},
          query_params: item.query_params || {},
          body: item.request_body,
          headersText: JSON.stringify(item.request_headers || {}, null, 2),
          queryText: JSON.stringify(item.query_params || {}, null, 2),
          bodyText:
            item.request_body == null
              ? ""
              : JSON.stringify(item.request_body, null, 2),
        },
        status: item.status_code,
        responseTimeMs: item.response_time_ms,
        responseHeaders: item.response_headers || {},
        responseBody: item.response_body,
        createdAt: item.created_at,
      })),
    });
  } catch (error) {
    console.error("Load request history error:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not load request history.",
    });
  }
});

// Delete one request history entry
app.delete("/api/request-history/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      success: false,
      message: "Invalid history entry ID.",
    });
  }

  try {
    const result = await pool.query(
      `DELETE FROM public.request_history WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, req.user.id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "History entry not found.",
      });
    }

    res.json({
      success: true,
      message: "History entry deleted.",
    });
  } catch (error) {
    console.error("Delete request history error:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not delete the history entry.",
    });
  }
});

// Clear request execution history
app.delete("/api/request-history", requireAuth, async (req, res) => {
  try {
    await pool.query(`DELETE FROM public.request_history WHERE user_id = $1`, [req.user.id]);
    res.json({
      success: true,
      message: "Request history cleared.",
    });
  } catch (error) {
    console.error("Clear request history error:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not clear request history.",
    });
  }
});

// Get all saved requests
app.get("/api/saved-requests", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, collection, method, url,
              headers, query_params, body, created_at,
              example_status_code, example_status_text,
              example_response_time_ms, example_response_headers,
              example_response_body, example_created_at,
              folder_path, body_type, body_data, "authorization",
              pre_request_script, test_script, tests
       FROM public.saved_requests
       WHERE user_id = $1
       ORDER BY id DESC`,
      [req.user.id]
    );

    const requests = result.rows.map(formatSavedRequest);

    res.json({
      success: true,
      requests,
    });
  } catch (error) {
    console.error("Load requests error:", error.message);

    res.status(500).json({
      success: false,
      message: "Could not load saved requests.",
    });
  }
});

// Execute a saved request and persist its actual response as a documentation example.
app.post("/api/saved-requests/:id/example-response", requireAuth, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      success: false,
      message: "Invalid request ID.",
    });
  }

  try {
    const saved = await pool.query(
      `SELECT id, method, url, headers, query_params, body
       FROM public.saved_requests WHERE id = $1 AND user_id = $2`,
      [id, req.user.id]
    );

    if (saved.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Saved request not found.",
      });
    }

    const request = saved.rows[0];
    if (!["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(request.method)) {
      return res.status(400).json({
        success: false,
        message: "Saved request has an invalid HTTP method.",
      });
    }

    let targetUrl;
    try {
      targetUrl = new URL(request.url);
      if (!["http:", "https:"].includes(targetUrl.protocol)) {
        throw new Error("Invalid URL protocol");
      }
    } catch {
      return res.status(400).json({
        success: false,
        message: "Saved request does not contain a valid HTTP or HTTPS URL.",
      });
    }

    const headers = request.headers || {};
    const query = request.query_params || {};
    if (
      typeof headers !== "object" ||
      Array.isArray(headers) ||
      typeof query !== "object" ||
      Array.isArray(query)
    ) {
      return res.status(400).json({
        success: false,
        message: "Saved request headers and query parameters must be JSON objects.",
      });
    }

    Object.entries(query).forEach(([key, value]) => {
      targetUrl.searchParams.set(key, String(value));
    });

    const result = await executeApiRequest(
      request.method,
      targetUrl,
      headers,
      request.body == null ? undefined : request.body
    );

    await pool.query(
      `INSERT INTO public.request_history
       (method, url, status_code, response_time_ms, created_at,
        request_headers, query_params, request_body, response_headers,
        response_body)
       VALUES ($1, $2, $3, $4, NOW(), $5::jsonb, $6::jsonb, $7::jsonb,
               $8::jsonb, $9::jsonb)`,
      [
        request.method,
        targetUrl.toString(),
        result.status,
        result.responseTimeMs,
        JSON.stringify(headers),
        JSON.stringify(query),
        request.body == null ? null : JSON.stringify(request.body),
        JSON.stringify(result.headers),
        JSON.stringify(result.body),
      ]
    );

    await pool.query(
      `UPDATE public.saved_requests
       SET example_status_code = $1,
           example_status_text = $2,
           example_response_time_ms = $3,
           example_response_headers = $4::jsonb,
           example_response_body = $5::jsonb,
           example_created_at = NOW()
       WHERE id = $6 AND user_id = $7`,
      [
        result.status,
        result.statusText,
        result.responseTimeMs,
        JSON.stringify(result.headers),
        JSON.stringify(result.body),
        id,
        req.user.id,
      ]
    );

    res.json({ success: true, exampleResponse: { ...result, createdAt: new Date() } });
  } catch (error) {
    console.error("Capture saved request response error:", error.message);
    res.status(502).json({
      success: false,
      message:
        error.name === "TimeoutError"
          ? "The API request timed out; no example response was saved."
          : "Could not execute the saved request or save its response example.",
    });
  }
});

// Save a new request
app.post("/api/saved-requests", requireAuth, async (req, res) => {
  const {
    name,
    collection,
    method,
    url,
    headersText,
    queryText,
    bodyText,
    folderPath,
    bodyType,
    bodyData,
    authorization,
    preRequestScript,
    testScript,
    tests,
    exampleResponse: exampleResponseInput,
  } = req.body || {};

  if (!name?.trim() || !url?.trim()) {
    return res.status(400).json({
      success: false,
      message: "Request name and URL are required.",
    });
  }

  if (!["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(method)) {
    return res.status(400).json({
      success: false,
      message: "Invalid HTTP method.",
    });
  }

  try {
    if (!url.includes("{{")) {
      const parsedUrl = new URL(url);
      if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        throw new Error("Invalid URL protocol");
      }
    }
  } catch {
    return res.status(400).json({
      success: false,
      message: "Enter a valid HTTP or HTTPS URL.",
    });
  }

  let headers;
  let queryParams;
  let body;
  let exampleResponse;

  try {
    headers = JSON.parse(headersText || "{}");
    queryParams = JSON.parse(queryText || "{}");
    body = parseSavedBody(bodyText, bodyType);
    exampleResponse = parseExampleResponse(exampleResponseInput);

    if (
      !headers ||
      typeof headers !== "object" ||
      Array.isArray(headers) ||
      !queryParams ||
      typeof queryParams !== "object" ||
      Array.isArray(queryParams)
    ) {
      throw new Error("Headers and query parameters must be JSON objects.");
    }
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: `Invalid request data: ${error.message}`,
    });
  }

  try {
    await pool.query(
      `INSERT INTO public.collections (name, user_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, LOWER(name)) DO NOTHING`,
      [collection?.trim() || "Default", req.user.id]
    );

    const result = await pool.query(
      `INSERT INTO public.saved_requests
       (name, collection, method, url, headers, query_params, body, created_at,
        example_status_code, example_status_text, example_response_time_ms,
        example_response_headers, example_response_body, example_created_at, user_id,
        folder_path, body_type, body_data, "authorization", pre_request_script,
        test_script, tests)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, NOW(),
               $8, $9, $10, $11::jsonb, $12::jsonb,
               CASE WHEN $8::integer IS NULL THEN NULL ELSE NOW() END,
               $13, $14, $15, $16::jsonb, $17::jsonb, $18, $19,
               $20::jsonb)
       RETURNING id, name, collection, method, url,
                 headers, query_params, body, created_at,
                 example_status_code, example_status_text,
                 example_response_time_ms, example_response_headers,
                example_response_body, example_created_at,
                folder_path, body_type, body_data, "authorization",
                pre_request_script, test_script, tests`,
      [
        name.trim(),
        collection?.trim() || "Default",
        method,
        url.trim(),
        JSON.stringify(headers),
        JSON.stringify(queryParams),
        body === null ? null : JSON.stringify(body),
        exampleResponse?.status ?? null,
        exampleResponse?.statusText ?? null,
        exampleResponse?.responseTimeMs ?? null,
        exampleResponse ? JSON.stringify(exampleResponse.headers) : null,
        exampleResponse ? JSON.stringify(exampleResponse.body) : null,
        req.user.id,
        typeof folderPath === "string" ? folderPath : "",
        ["json", "xml", "text", "form-data", "urlencoded", "none"].includes(bodyType)
          ? bodyType
          : "json",
        bodyData && typeof bodyData === "object" ? JSON.stringify(bodyData) : null,
        authorization && typeof authorization === "object" ? JSON.stringify(authorization) : "{}",
        typeof preRequestScript === "string" ? preRequestScript : "",
        typeof testScript === "string" ? testScript : "",
        Array.isArray(tests) ? JSON.stringify(tests) : "[]",
      ]
    );

    res.status(201).json({
      success: true,
      request: formatSavedRequest(result.rows[0]),
      message: "Request saved successfully!",
    });
  } catch (error) {
    console.error("Save request error:", error.message);

    res.status(500).json({
      success: false,
      message: "Could not save the request to PostgreSQL.",
    });
  }
});

// Update an existing saved request
app.put("/api/saved-requests/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      success: false,
      message: "Invalid request ID.",
    });
  }

  const {
    name,
    collection,
    method,
    url,
    headersText,
    queryText,
    bodyText,
    folderPath,
    bodyType,
    bodyData,
    authorization,
    preRequestScript,
    testScript,
    tests,
    exampleResponse: exampleResponseInput,
  } = req.body || {};

  if (!name?.trim() || !url?.trim()) {
    return res.status(400).json({
      success: false,
      message: "Request name and URL are required.",
    });
  }

  if (!["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(method)) {
    return res.status(400).json({
      success: false,
      message: "Invalid HTTP method.",
    });
  }

  let headers;
  let queryParams;
  let body;
  let exampleResponse;

  try {
    if (!url.includes("{{")) {
      const parsedUrl = new URL(url);
      if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        throw new Error("Invalid URL protocol");
      }
    }

    headers = JSON.parse(headersText || "{}");
    queryParams = JSON.parse(queryText || "{}");
    body = parseSavedBody(bodyText, bodyType);
    exampleResponse = parseExampleResponse(exampleResponseInput);

    if (
      !headers ||
      typeof headers !== "object" ||
      Array.isArray(headers) ||
      !queryParams ||
      typeof queryParams !== "object" ||
      Array.isArray(queryParams)
    ) {
      throw new Error("Headers and query parameters must be JSON objects.");
    }
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: `Invalid request data: ${error.message}`,
    });
  }

  try {
    await pool.query(
      `INSERT INTO public.collections (name, user_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, LOWER(name)) DO NOTHING`,
      [collection?.trim() || "Default", req.user.id]
    );

    const result = await pool.query(
      `UPDATE public.saved_requests
       SET name = $1,
           collection = $2,
           method = $3,
           url = $4,
           headers = $5::jsonb,
           query_params = $6::jsonb,
           body = $7::jsonb,
           example_status_code = CASE WHEN $9::integer IS NULL THEN example_status_code ELSE $9::integer END,
           example_status_text = CASE WHEN $9::integer IS NULL THEN example_status_text ELSE $10::text END,
           example_response_time_ms = CASE WHEN $9::integer IS NULL THEN example_response_time_ms ELSE $11::integer END,
           example_response_headers = CASE WHEN $9::integer IS NULL THEN example_response_headers ELSE $12::jsonb END,
           example_response_body = CASE WHEN $9::integer IS NULL THEN example_response_body ELSE $13::jsonb END,
          example_created_at = CASE WHEN $9::integer IS NULL THEN example_created_at ELSE NOW() END,
          folder_path = $15,
          body_type = $16,
          body_data = $17::jsonb,
          "authorization" = $18::jsonb,
          pre_request_script = $19,
          test_script = $20,
          tests = $21::jsonb
       WHERE id = $8 AND user_id = $14
       RETURNING id, name, collection, method, url,
                 headers, query_params, body, created_at,
                 example_status_code, example_status_text,
                 example_response_time_ms, example_response_headers,
                 example_response_body, example_created_at,
                 folder_path, body_type, body_data, "authorization",
                 pre_request_script, test_script, tests`,
      [
        name.trim(),
        collection?.trim() || "Default",
        method,
        url.trim(),
        JSON.stringify(headers),
        JSON.stringify(queryParams),
        body === null ? null : JSON.stringify(body),
        id,
        exampleResponse?.status ?? null,
        exampleResponse?.statusText ?? null,
        exampleResponse?.responseTimeMs ?? null,
        exampleResponse ? JSON.stringify(exampleResponse.headers) : null,
        exampleResponse ? JSON.stringify(exampleResponse.body) : null,
        req.user.id,
        typeof folderPath === "string" ? folderPath : "",
        ["json", "xml", "text", "form-data", "urlencoded", "none"].includes(bodyType)
          ? bodyType
          : "json",
        bodyData && typeof bodyData === "object" ? JSON.stringify(bodyData) : null,
        authorization && typeof authorization === "object" ? JSON.stringify(authorization) : "{}",
        typeof preRequestScript === "string" ? preRequestScript : "",
        typeof testScript === "string" ? testScript : "",
        Array.isArray(tests) ? JSON.stringify(tests) : "[]",
      ]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Saved request not found.",
      });
    }

    res.json({
      success: true,
      request: formatSavedRequest(result.rows[0]),
      message: "Request updated successfully!",
    });
  } catch (error) {
    console.error("Update request error:", error.message);

    res.status(500).json({
      success: false,
      message: "Could not update the request.",
    });
  }
});

// Delete a saved request
app.delete("/api/saved-requests/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      success: false,
      message: "Invalid request ID.",
    });
  }

  try {
    const result = await pool.query(
      `DELETE FROM public.saved_requests
       WHERE id = $1 AND user_id = $2
       RETURNING id`,
      [id, req.user.id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Saved request not found.",
      });
    }

    res.json({
      success: true,
      message: "Request deleted successfully!",
    });
  } catch (error) {
    console.error("Delete request error:", error.message);

    res.status(500).json({
      success: false,
      message: "Could not delete the request.",
    });
  }
});

// Get collections and their saved-request counts
app.get("/api/collections", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.id, c.name, COUNT(r.id)::int AS request_count
       FROM public.collections AS c
       LEFT JOIN public.saved_requests AS r ON r.collection = c.name AND r.user_id = $1
       WHERE c.user_id = $1
       GROUP BY c.id, c.name
       ORDER BY c.name`,
      [req.user.id]
    );

    res.json({
      success: true,
      collections: result.rows,
    });
  } catch (error) {
    console.error("Load collections error:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not load collections.",
    });
  }
});

// Create a collection
app.post("/api/collections", requireAuth, async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";

  if (!name) {
    return res.status(400).json({
      success: false,
      message: "Collection name is required.",
    });
  }

  try {
    const result = await pool.query(
      `INSERT INTO public.collections (name, user_id)
       VALUES ($1, $2)
       RETURNING id, name`,
      [name, req.user.id]
    );

    res.status(201).json({
      success: true,
      collection: { ...result.rows[0], request_count: 0 },
      message: "Collection created successfully.",
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "A collection with that name already exists.",
      });
    }

    console.error("Create collection error:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not create the collection.",
    });
  }
});

// Rename a collection and update requests assigned to it
app.put("/api/collections/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";

  if (!Number.isInteger(id) || id <= 0 || !name) {
    return res.status(400).json({
      success: false,
      message: "A valid collection ID and name are required.",
    });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const current = await client.query(
      `SELECT id, name FROM public.collections WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [id, req.user.id]
    );

    if (current.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        success: false,
        message: "Collection not found.",
      });
    }

    if (current.rows[0].name === "Default") {
      await client.query("ROLLBACK");
      return res.status(400).json({
        success: false,
        message: "The Default collection cannot be renamed.",
      });
    }

    await client.query(
      `UPDATE public.saved_requests SET collection = $1 WHERE collection = $2 AND user_id = $3`,
      [name, current.rows[0].name, req.user.id]
    );
    const updated = await client.query(
      `UPDATE public.collections SET name = $1 WHERE id = $2 AND user_id = $3
       RETURNING id, name`,
      [name, id, req.user.id]
    );
    await client.query("COMMIT");

    res.json({
      success: true,
      collection: { ...updated.rows[0] },
      message: "Collection renamed successfully.",
    });
  } catch (error) {
    await client.query("ROLLBACK");

    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "A collection with that name already exists.",
      });
    }

    console.error("Rename collection error:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not rename the collection.",
    });
  } finally {
    client.release();
  }
});

// Delete a collection, moving its saved requests to Default
app.delete("/api/collections/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({
      success: false,
      message: "Invalid collection ID.",
    });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const current = await client.query(
      `SELECT id, name FROM public.collections WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [id, req.user.id]
    );

    if (current.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        success: false,
        message: "Collection not found.",
      });
    }

    if (current.rows[0].name === "Default") {
      await client.query("ROLLBACK");
      return res.status(400).json({
        success: false,
        message: "The Default collection cannot be deleted.",
      });
    }

    const defaultCollection = await client.query(
      `SELECT id FROM public.collections WHERE user_id = $1 AND LOWER(name) = LOWER('Default') LIMIT 1 FOR UPDATE`,
      [req.user.id]
    );

    if (defaultCollection.rowCount === 0) {
      const insertedDefault = await client.query(
        `INSERT INTO public.collections (name, user_id)
         VALUES ('Default', $1)
         RETURNING id`,
        [req.user.id]
      );
      if (insertedDefault.rowCount === 0) {
        throw new Error("Unable to create the Default collection for this user.");
      }
    }

    await client.query(
      `UPDATE public.saved_requests SET collection = 'Default' WHERE collection = $1 AND user_id = $2`,
      [current.rows[0].name, req.user.id]
    );
    await client.query(`DELETE FROM public.collections WHERE id = $1 AND user_id = $2`, [id, req.user.id]);
    await client.query("COMMIT");

    res.json({
      success: true,
      message: "Collection deleted; its requests were moved to Default.",
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Delete collection error:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not delete the collection.",
    });
  } finally {
    client.release();
  }
});

app.get("/api/environments", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, variables, created_at, updated_at
       FROM public.environments
       WHERE user_id = $1
       ORDER BY name`,
      [req.user.id]
    );
    res.json({ success: true, environments: result.rows });
  } catch (error) {
    console.error("Load environments error:", error.message);
    res.status(500).json({ success: false, message: "Could not load environments." });
  }
});

app.post("/api/environments", requireAuth, async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const variables = req.body?.variables;

  if (!name || !variables || typeof variables !== "object" || Array.isArray(variables)) {
    return res.status(400).json({
      success: false,
      message: "Environment name and a variables object are required.",
    });
  }

  try {
    const result = await pool.query(
      `INSERT INTO public.environments (name, variables, user_id)
       VALUES ($1, $2::jsonb, $3)
       RETURNING id, name, variables, created_at, updated_at`,
      [name, JSON.stringify(variables), req.user.id]
    );
    res.status(201).json({ success: true, environment: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "An environment with that name already exists." });
    }
    console.error("Create environment error:", error.message);
    res.status(500).json({ success: false, message: "Could not create the environment." });
  }
});

app.put("/api/environments/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const variables = req.body?.variables;

  if (
    !Number.isInteger(id) ||
    id <= 0 ||
    !name ||
    !variables ||
    typeof variables !== "object" ||
    Array.isArray(variables)
  ) {
    return res.status(400).json({
      success: false,
      message: "A valid environment ID, name and variables object are required.",
    });
  }

  try {
    const result = await pool.query(
      `UPDATE public.environments
       SET name = $1, variables = $2::jsonb, updated_at = NOW()
       WHERE id = $3 AND user_id = $4
       RETURNING id, name, variables, created_at, updated_at`,
      [name, JSON.stringify(variables), id, req.user.id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Environment not found." });
    }
    res.json({ success: true, environment: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ success: false, message: "An environment with that name already exists." });
    }
    console.error("Update environment error:", error.message);
    res.status(500).json({ success: false, message: "Could not update the environment." });
  }
});

app.delete("/api/environments/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ success: false, message: "Invalid environment ID." });
  }

  try {
    const result = await pool.query(
      `DELETE FROM public.environments WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, req.user.id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: "Environment not found." });
    }
    res.json({ success: true, message: "Environment deleted." });
  } catch (error) {
    console.error("Delete environment error:", error.message);
    res.status(500).json({ success: false, message: "Could not delete the environment." });
  }
});

app.post("/api/import/openapi", requireAuth, async (req, res) => {
  let spec = req.body?.spec;
  if (!spec && typeof req.body?.specText === "string") {
    try {
      spec = YAML.parse(req.body.specText);
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: `OpenAPI document is not valid JSON or YAML: ${error.message}`,
      });
    }
  }
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    return res.status(400).json({
      success: false,
      message: "Provide an OpenAPI or Swagger specification object.",
    });
  }

  const title =
    typeof spec.info?.title === "string" && spec.info.title.trim()
      ? spec.info.title.trim()
      : "Imported API";
  const serverUrl =
    (Array.isArray(spec.servers) && spec.servers[0]?.url) ||
    (typeof spec.host === "string"
      ? `${spec.schemes?.[0] || "https"}://${spec.host}${spec.basePath || ""}`
      : "");

  try {
    await pool.query(
      `INSERT INTO public.collections (name, user_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, LOWER(name)) DO NOTHING`,
      [title, req.user.id]
    );

    const imported = [];
    for (const [path, pathItem] of Object.entries(spec.paths || {})) {
      for (const method of ["get", "post", "put", "patch", "delete", "head", "options"]) {
        const operation = pathItem[method];
        if (!operation) continue;
        const upperMethod = method.toUpperCase();
        const url = `${serverUrl.replace(/\/$/, "")}${path}`;
        const query = {};
        const headers = {};
        for (const parameter of [
          ...(pathItem.parameters || []),
          ...(operation.parameters || []),
        ]) {
          if (parameter.in === "query") query[parameter.name] = "";
          if (parameter.in === "header") headers[parameter.name] = "";
        }

        let bodyType = "none";
        let bodyJson = null;
        if (operation.requestBody) {
          const content = operation.requestBody.content || {};
          if (content["application/json"]) {
            bodyType = "json";
            bodyJson = content["application/json"].example ?? null;
          } else if (content["application/xml"]) {
            bodyType = "xml";
          } else if (content["application/x-www-form-urlencoded"]) {
            bodyType = "urlencoded";
          } else if (content["multipart/form-data"]) {
            bodyType = "form-data";
          }
        }

        const result = await pool.query(
          `INSERT INTO public.saved_requests
           (name, collection, method, url, headers, query_params, body,
            body_type, body_data, folder_path, pre_request_script, test_script,
            tests, "authorization", user_id)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,
                   $8,$9::jsonb,'',$10,$11,'[]'::jsonb,'{}'::jsonb,$12)
           RETURNING id, name, collection, method, url`,
          [
            operation.summary || `${upperMethod} ${path}`,
            title,
            upperMethod,
            url,
            JSON.stringify(headers),
            JSON.stringify(query),
            bodyJson == null ? null : JSON.stringify(bodyJson),
            bodyType,
            null,
            "",
            "",
            req.user.id,
          ]
        );
        imported.push(result.rows[0]);
      }
    }

    res.status(201).json({
      success: true,
      collection: title,
      importedCount: imported.length,
      requests: imported,
    });
  } catch (error) {
    console.error("Import OpenAPI error:", error.message);
    res.status(500).json({ success: false, message: "Could not import the API specification." });
  }
});

app.post("/api/import/postman", requireAuth, async (req, res) => {
  const collection = req.body?.collection;
  if (!collection || typeof collection !== "object" || Array.isArray(collection)) {
    return res.status(400).json({ success: false, message: "Provide a Postman collection JSON object." });
  }

  const collectionName =
    typeof collection.info?.name === "string" && collection.info.name.trim()
      ? collection.info.name.trim()
      : "Imported Collection";

  try {
    await pool.query(
      `INSERT INTO public.collections (name, user_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, LOWER(name)) DO NOTHING`,
      [collectionName, req.user.id]
    );

    const imported = [];

    async function walk(items, folderPath = "") {
      for (const item of items || []) {
        if (Array.isArray(item.item)) {
          const nextPath = folderPath ? `${folderPath}/${item.name}` : item.name;
          await walk(item.item, nextPath);
          continue;
        }

        const request = item.request;
        if (!request || typeof request.url === "undefined") continue;

        const method =
          typeof request.method === "string"
            ? request.method.toUpperCase()
            : "GET";
        if (!["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(method)) continue;

        let url = "";
        if (typeof request.url === "string") {
          url = request.url;
        } else if (Array.isArray(request.url?.raw)) {
          url = request.url.raw.join("");
        } else if (typeof request.url?.raw === "string") {
          url = request.url.raw;
        }
        if (!url) continue;

        const headers = {};
        for (const header of request.header || []) {
          if (!header.disabled && typeof header.key === "string") {
            headers[header.key] = header.value ?? "";
          }
        }

        const query = {};
        for (const parameter of request.url?.query || []) {
          if (!parameter.disabled && typeof parameter.key === "string") {
            query[parameter.key] = parameter.value ?? "";
          }
        }

        let bodyType = "none";
        let bodyData = null;
        let bodyText = "";
        const body = request.body;
        if (body?.mode === "raw") {
          bodyText = typeof body.raw === "string" ? body.raw : "";
          const language = body.options?.raw?.language;
          bodyType = language === "xml" ? "xml" : "json";
        } else if (body?.mode === "urlencoded") {
          bodyType = "urlencoded";
          bodyData = Object.fromEntries(
            (body.urlencoded || [])
              .filter((entry) => !entry.disabled)
              .map((entry) => [entry.key, entry.value ?? ""])
          );
        } else if (body?.mode === "formdata") {
          bodyType = "form-data";
          bodyData = Object.fromEntries(
            (body.formdata || [])
              .filter((entry) => !entry.disabled)
              .map((entry) => [entry.key, entry.value ?? entry.src ?? ""])
          );
        }

        const testScript =
          (item.event || [])
            .filter((event) => event.listen === "test")
            .map((event) => event.script?.exec?.join("\n") || "")
            .join("\n");
        const auth = request.auth || {};
        let authorization = {};
        if (auth.type === "bearer") {
          const token = (auth.bearer || []).find((entry) => entry.key === "token");
          authorization = { type: "bearer", token: token?.value || "" };
        } else if (auth.type === "apikey") {
          const authFields = Object.fromEntries(
            (auth.apikey || []).map((entry) => [entry.key, entry.value]),
          );
          authorization = {
            type: "apiKey",
            key: authFields.key || "",
            value: authFields.value || "",
          };
        }
        const preRequestScript =
          (item.event || [])
            .filter((event) => event.listen === "prerequest")
            .map((event) => event.script?.exec?.join("\n") || "")
            .join("\n");

        let bodyJson = null;
        if (bodyText.trim() && bodyType === "json") {
          try {
            bodyJson = JSON.parse(bodyText);
          } catch {
            bodyJson = bodyText;
          }
        }

        const result = await pool.query(
          `INSERT INTO public.saved_requests
           (name, collection, method, url, headers, query_params, body,
            body_type, body_data, folder_path, pre_request_script, test_script,
            tests, "authorization", user_id)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,
                   $8,$9::jsonb,$10,$11,$12,'[]'::jsonb,$13::jsonb,$14)
           RETURNING id, name, collection, method, url`,
          [
            typeof item.name === "string" ? item.name : `${method} Request`,
            collectionName,
            method,
            url,
            JSON.stringify(headers),
            JSON.stringify(query),
            bodyJson === null ? null : JSON.stringify(bodyJson),
            bodyType,
            bodyData ? JSON.stringify(bodyData) : null,
            folderPath,
            preRequestScript,
            testScript,
            JSON.stringify(authorization),
            req.user.id,
          ]
        );
        imported.push(result.rows[0]);
      }
    }

    await walk(collection.item);
    res.status(201).json({
      success: true,
      collection: collectionName,
      importedCount: imported.length,
      requests: imported,
    });
  } catch (error) {
    console.error("Import Postman collection error:", error.message);
    res.status(500).json({ success: false, message: "Could not import the Postman collection." });
  }
});

app.get("/api/export/postman", requireAuth, async (req, res) => {
  try {
    const [collectionsResult, requestsResult] = await Promise.all([
      pool.query(
        `SELECT id, name FROM public.collections WHERE user_id = $1 ORDER BY name`,
        [req.user.id]
      ),
      pool.query(
        `SELECT id, name, collection, method, url, headers, query_params, body,
                body_type, body_data, folder_path, pre_request_script, test_script,
                "authorization", tests
         FROM public.saved_requests
         WHERE user_id = $1
         ORDER BY id`,
        [req.user.id]
      ),
    ]);

    function toPostmanItem(request) {
      const body = {};
      if (request.body_type === "urlencoded") {
        body.mode = "urlencoded";
        body.urlencoded = Object.entries(request.body_data || {}).map(([key, value]) => ({
          key,
          value,
        }));
      } else if (request.body_type === "form-data") {
        body.mode = "formdata";
        body.formdata = Object.entries(request.body_data || {}).map(([key, value]) => ({
          key,
          value,
        }));
      } else if (request.body_type === "json" || request.body_type === "xml" || request.body_type === "text") {
        body.mode = "raw";
        body.raw =
          typeof request.body === "string"
            ? request.body
            : JSON.stringify(request.body ?? "", null, 2);
        body.options = {
          raw: {
            language: request.body_type === "xml" ? "xml" : "json",
          },
        };
      }

      let requestUrl;
      try {
        requestUrl = new URL(request.url.replace(/\{\{[^{}]+\}\}/g, "openapi-placeholder"));
      } catch {
        requestUrl = new URL(
          request.url.replace(/\{\{[^{}]+\}\}/g, "openapi-placeholder"),
          "https://api.example.invalid",
        );
      }
      const query = Object.entries(request.query_params || {}).map(([key, value]) => ({
        key,
        value: String(value),
      }));
      const exported = {
        name: request.name,
        request: {
          method: request.method,
          header: Object.entries(request.headers || {}).map(([key, value]) => ({
            key,
            value: String(value),
          })),
          url: {
            raw: request.url,
            protocol: requestUrl.protocol.replace(":", ""),
            host: requestUrl.hostname.split("."),
            path: requestUrl.pathname.split("/").filter(Boolean),
            query,
          },
          body: Object.keys(body).length ? body : undefined,
        },
        event: [
          request.pre_request_script
            ? {
                listen: "prerequest",
                script: { type: "text/javascript", exec: request.pre_request_script.split("\n") },
              }
            : null,
          request.test_script
            ? {
                listen: "test",
                script: { type: "text/javascript", exec: request.test_script.split("\n") },
              }
            : null,
        ].filter(Boolean),
      };
      if (request.authorization?.type === "bearer") {
        exported.request.auth = {
          type: "bearer",
          bearer: [{ key: "token", value: request.authorization.token || "", type: "string" }],
        };
      } else if (request.authorization?.type === "apiKey") {
        exported.request.auth = {
          type: "apikey",
          apikey: [
            { key: "key", value: request.authorization.key || "", type: "string" },
            { key: "value", value: request.authorization.value || "", type: "string" },
            { key: "in", value: "header", type: "string" },
          ],
        };
      }
      return exported;
    }

    const groups = collectionsResult.rows.map((collection) => {
      const root = { requests: [], folders: new Map() };
      for (const request of requestsResult.rows.filter(
        (item) => item.collection === collection.name,
      )) {
        let current = root;
        const segments = (request.folder_path || "")
          .split("/")
          .map((segment) => segment.trim())
          .filter(Boolean);
        for (const segment of segments) {
          if (!current.folders.has(segment)) {
            current.folders.set(segment, { requests: [], folders: new Map() });
          }
          current = current.folders.get(segment);
        }
        current.requests.push(toPostmanItem(request));
      }

      function serializeNode(node) {
        return [
          ...node.requests,
          ...[...node.folders.entries()].map(([name, child]) => ({
            name,
            item: serializeNode(child),
          })),
        ];
      }

      return {
        name: collection.name,
        item: serializeNode(root),
      };
    });

    res.json({
      success: true,
      collection: {
        info: {
          name: "API Studio Export",
          schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
        },
        item: groups,
      },
    });
  } catch (error) {
    console.error("Export Postman collection error:", error.message);
    res.status(500).json({ success: false, message: "Could not export Postman collections." });
  }
});

app.get("/api/export/openapi", requireAuth, async (req, res) => {
  const format = req.query.format === "yaml" ? "yaml" : "json";

  try {
    const result = await pool.query(
      `SELECT name, collection, method, url, headers, query_params, body, body_type
       FROM public.saved_requests
       WHERE user_id = $1
       ORDER BY collection, name`,
      [req.user.id]
    );
    const paths = {};
    const servers = new Map();

    for (const request of result.rows) {
      let parsedUrl;
      try {
        parsedUrl = new URL(
          request.url.replace(/\{\{([^{}]+)\}\}/g, "openapi-placeholder"),
          "https://api.example.invalid",
        );
      } catch (error) {
        console.warn("Skipping invalid URL during OpenAPI export:", error.message);
        continue;
      }

      servers.set(parsedUrl.origin, { url: parsedUrl.origin });
      const path = parsedUrl.pathname.replace(
        /openapi-placeholder/g,
        "{variable}",
      );
      const operation = {
        summary: request.name,
        description: `Collection: ${request.collection}`,
        parameters: [
          ...Object.keys(request.query_params || {}).map((name) => ({
            name,
            in: "query",
            required: false,
            schema: { type: "string" },
          })),
          ...Object.keys(request.headers || {}).map((name) => ({
            name,
            in: "header",
            required: false,
            schema: { type: "string" },
          })),
        ],
        responses: {
          default: { description: "Response from this saved request." },
        },
      };

      if (["json", "xml", "text"].includes(request.body_type) && request.body != null) {
        const contentType =
          request.body_type === "xml"
            ? "application/xml"
            : request.body_type === "text"
              ? "text/plain"
              : "application/json";
        operation.requestBody = {
          content: {
            [contentType]: {
              schema: { type: "object" },
              example: request.body,
            },
          },
        };
      }

      paths[path] ||= {};
      paths[path][request.method.toLowerCase()] = operation;
    }

    const spec = {
      openapi: "3.0.3",
      info: { title: "API Studio Export", version: "1.0.0" },
      servers: [...servers.values()],
      paths,
    };

    if (format === "yaml") {
      return res.json({ success: true, format, document: YAML.stringify(spec) });
    }
    return res.json({ success: true, format, document: spec });
  } catch (error) {
    console.error("Export OpenAPI document error:", error.message);
    res.status(500).json({ success: false, message: "Could not export the OpenAPI document." });
  }
});

app.use("/api", (req, res) => {
  res.status(404).json({
    success: false,
    message: "API endpoint not found.",
  });
});

app.use((error, req, res, next) => {
  if (!req.path.startsWith("/api/")) {
    return next(error);
  }

  console.error("API middleware error:", error.message);
  const status = error.type === "entity.parse.failed" ? 400 : 500;
  res.status(status).json({
    success: false,
    message:
      status === 400
        ? "Request body must contain valid JSON."
        : "Unexpected backend error.",
  });
});

async function ensureUserScopedSchema() {
  const statements = [
    `CREATE TABLE IF NOT EXISTS public.users (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(255) NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_idx ON public.users (LOWER(email));`,
    `CREATE TABLE IF NOT EXISTS public.collections (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      user_id INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE TABLE IF NOT EXISTS public.saved_requests (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      collection TEXT NOT NULL DEFAULT 'Default',
      method TEXT NOT NULL,
      url TEXT NOT NULL,
      headers JSONB NOT NULL DEFAULT '{}'::jsonb,
      query_params JSONB NOT NULL DEFAULT '{}'::jsonb,
      body JSONB,
      user_id INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE TABLE IF NOT EXISTS public.request_history (
      id SERIAL PRIMARY KEY,
      method VARCHAR(10) NOT NULL,
      url TEXT NOT NULL,
      status_code INTEGER,
      response_time_ms INTEGER,
      created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW(),
      request_headers JSONB NOT NULL DEFAULT '{}'::jsonb,
      query_params JSONB NOT NULL DEFAULT '{}'::jsonb,
      request_body JSONB,
      response_headers JSONB NOT NULL DEFAULT '{}'::jsonb,
      response_body JSONB,
      user_id INTEGER
    );`,
    `CREATE TABLE IF NOT EXISTS public.environments (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      variables JSONB NOT NULL DEFAULT '{}'::jsonb,
      user_id INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS folder_path TEXT;`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS body_type TEXT NOT NULL DEFAULT 'json';`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS body_data JSONB;`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS "authorization" JSONB NOT NULL DEFAULT '{}'::jsonb;`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS pre_request_script TEXT;`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS test_script TEXT;`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS tests JSONB NOT NULL DEFAULT '[]'::jsonb;`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS example_status_code INTEGER;`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS example_status_text TEXT;`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS example_response_time_ms INTEGER;`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS example_response_headers JSONB;`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS example_response_body JSONB;`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS example_created_at TIMESTAMPTZ;`,
    `ALTER TABLE public.collections ADD COLUMN IF NOT EXISTS user_id INTEGER;`,
    `ALTER TABLE public.saved_requests ADD COLUMN IF NOT EXISTS user_id INTEGER;`,
    `ALTER TABLE public.request_history ADD COLUMN IF NOT EXISTS user_id INTEGER;`,
    `ALTER TABLE public.request_history ADD COLUMN IF NOT EXISTS request_headers JSONB NOT NULL DEFAULT '{}'::jsonb;`,
    `ALTER TABLE public.request_history ADD COLUMN IF NOT EXISTS query_params JSONB NOT NULL DEFAULT '{}'::jsonb;`,
    `ALTER TABLE public.request_history ADD COLUMN IF NOT EXISTS request_body JSONB;`,
    `ALTER TABLE public.request_history ADD COLUMN IF NOT EXISTS response_headers JSONB NOT NULL DEFAULT '{}'::jsonb;`,
    `ALTER TABLE public.request_history ADD COLUMN IF NOT EXISTS response_body JSONB;`,
    `ALTER TABLE public.collections DROP CONSTRAINT IF EXISTS collections_name_key;`,
    `CREATE UNIQUE INDEX IF NOT EXISTS collections_user_name_unique_idx ON public.collections (user_id, LOWER(name));`,
    `CREATE INDEX IF NOT EXISTS collections_user_id_idx ON public.collections (user_id);`,
    `CREATE INDEX IF NOT EXISTS saved_requests_user_id_idx ON public.saved_requests (user_id);`,
    `CREATE INDEX IF NOT EXISTS request_history_user_id_idx ON public.request_history (user_id);`,
    `DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'collections_user_id_fkey' AND conrelid = 'public.collections'::regclass) THEN
        ALTER TABLE public.collections ADD CONSTRAINT collections_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users (id);
      END IF;
    END $$;`,
    `DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'saved_requests_user_id_fkey' AND conrelid = 'public.saved_requests'::regclass) THEN
        ALTER TABLE public.saved_requests ADD CONSTRAINT saved_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users (id);
      END IF;
    END $$;`,
    `DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'request_history_user_id_fkey' AND conrelid = 'public.request_history'::regclass) THEN
        ALTER TABLE public.request_history ADD CONSTRAINT request_history_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users (id);
      END IF;
    END $$;`,
    `DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'environments_user_id_fkey' AND conrelid = 'public.environments'::regclass) THEN
        ALTER TABLE public.environments ADD CONSTRAINT environments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users (id);
      END IF;
    END $$;`,
  ];

  for (const statement of statements) {
    try {
      await pool.query(statement);
    } catch (error) {
      console.warn("Schema check warning:", error.message);
    }
  }
}

async function startServer() {
  try {
    await ensureUserScopedSchema();
    const server = app.listen(settings.appPort, () => {
      console.log(`Backend running at http://localhost:${settings.appPort}`);
    });

    function shutDown() {
      server.close(() => {
        pool.end().finally(() => process.exit(0));
      });
    }

    process.on("SIGINT", shutDown);
    process.on("SIGTERM", shutDown);
  } catch (error) {
    console.error("Application startup failed:", error.message);
    process.exit(1);
  }
}

startServer();