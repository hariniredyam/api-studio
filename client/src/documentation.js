function parseObject(value, label) {
  let parsed;
  try {
    parsed = JSON.parse(value || "{}");
  } catch {
    throw new Error(`${label} must be valid JSON.`);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object of name/value pairs.`);
  }
  return parsed;
}

export function downloadDocumentation(requests) {
  const documentation = generateOpenApi(requests);
  const blob = new Blob([JSON.stringify(documentation, null, 2)], {
    type: "application/json",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "api-documentation.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function generateOpenApi(requests) {
  const paths = {};
  const servers = new Map();
  const exampleOwners = new WeakMap();

  for (const [index, request] of requests.entries()) {
    const url = new URL(request.url);
    servers.set(url.origin, { url: url.origin });
    const path = url.pathname || "/";
    const method = request.method.toLowerCase();
    const requestKey = `request-${request.id ?? index}`;
    const query = Object.fromEntries(url.searchParams.entries());
    Object.assign(query, parseObject(request.queryText, "Query parameters"));
    const headers = parseObject(request.headersText, "Headers");
    for (const [name, value] of Object.entries(query)) {
      if (value === null || typeof value === "object") {
        throw new Error(`Query parameter "${name}" must have a scalar value.`);
      }
    }
    const parameters = [
      ...Object.entries(query).map(([name, value]) => ({
        name,
        in: "query",
        required: false,
        schema: {
          type: typeof value === "number" || typeof value === "boolean"
            ? typeof value
            : "string",
        },
      })),
      ...Object.keys(headers).map((name) => ({
        name,
        in: "header",
        required: false,
        schema: { type: "string" },
      })),
    ];

    const requestBodyText =
      typeof request.bodyText === "string"
        ? request.bodyText
        : request.body == null
          ? ""
          : JSON.stringify(request.body);
    let requestBody;

    if (["post", "put", "patch"].includes(method) && requestBodyText.trim()) {
      let example;

      try {
        example = JSON.parse(requestBodyText);
      } catch {
        example = requestBodyText;
      }

      const bodyHeaders = Object.fromEntries(
        Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
      );
      const contentType = bodyHeaders["content-type"] || "application/json";
      const type =
        example === null
          ? "null"
          : Array.isArray(example)
            ? "array"
            : typeof example;
      const bodyContent = {
        schema: { type },
        example,
      };
      exampleOwners.set(bodyContent, requestKey);

      requestBody = {
        required: true,
        content: {
          [contentType]: bodyContent,
        },
      };
    }

    const exampleResponse = request.exampleResponse;
    const responses = {};

    if (exampleResponse?.status != null) {
      const responseHeaders = exampleResponse.headers || {};
      const contentType = Object.entries(responseHeaders).find(
        ([name]) => name.toLowerCase() === "content-type",
      )?.[1]?.split(";")[0];
      const response = {
        description:
          exampleResponse.statusText || `Response ${exampleResponse.status}`,
      };

      if (Object.keys(responseHeaders).length > 0) {
        response.headers = Object.fromEntries(
          Object.entries(responseHeaders).map(([name, value]) => [
            name,
            { schema: { type: "string" }, example: value },
          ]),
        );
      }

      if (exampleResponse.body != null) {
        const responseContent = {
          example: exampleResponse.body,
        };
        exampleOwners.set(responseContent, requestKey);
        response.content = {
          [contentType || "application/json"]: responseContent,
        };
      }

      responses[String(exampleResponse.status)] = response;
    } else {
      responses.default = { description: "No response example has been stored." };
    }

    const savedRequest = {
      id: request.id ?? null,
      name: request.name || `${request.method} ${path}`,
      url: request.url,
      parameters: JSON.parse(JSON.stringify(parameters)),
      ...(requestBody
        ? { requestBody: JSON.parse(JSON.stringify(requestBody)) }
        : {}),
      responses: JSON.parse(JSON.stringify(responses)),
    };

    const savedOperation = {
      summary: savedRequest.name,
      parameters,
      responses,
      ...(requestBody ? { requestBody } : {}),
    };

    const operationKey = method.toLowerCase();
    paths[path] ??= {};
    const operation = paths[path][operationKey];

    if (!operation) {
      paths[path][operationKey] = {
        ...savedOperation,
        "x-saved-requests": [savedRequest],
      };
      continue;
    }

    operation["x-saved-requests"].push(savedRequest);

    const existingParameters = new Set(
      operation.parameters.map((parameter) => `${parameter.in}:${parameter.name}`),
    );
    for (const parameter of parameters) {
      const key = `${parameter.in}:${parameter.name}`;
      if (!existingParameters.has(key)) {
        operation.parameters.push(parameter);
        existingParameters.add(key);
      }
    }

    if (requestBody) {
      if (!operation.requestBody) {
        operation.requestBody = requestBody;
      } else {
        for (const [mediaType, content] of Object.entries(requestBody.content)) {
          const existingContent = operation.requestBody.content[mediaType];
          if (!existingContent) {
            operation.requestBody.content[mediaType] = content;
            continue;
          }

          if (Object.hasOwn(existingContent, "example")) {
            existingContent.examples = {
              [exampleOwners.get(existingContent) || `${requestKey}-1`]: {
                value: existingContent.example,
              },
            };
            delete existingContent.example;
          }
          existingContent.examples ??= {};
          existingContent.examples[requestKey] = {
            summary: savedRequest.name,
            value: content.example,
          };
        }
      }
    }

    for (const [status, response] of Object.entries(responses)) {
      const existingResponse = operation.responses[status];
      if (!existingResponse) {
        operation.responses[status] = response;
        continue;
      }

      if (!response.content) continue;
      existingResponse.content ??= {};
      for (const [mediaType, content] of Object.entries(response.content)) {
        const existingContent = existingResponse.content[mediaType];
        if (!existingContent) {
          existingResponse.content[mediaType] = content;
          continue;
        }

        if (Object.hasOwn(existingContent, "example")) {
          existingContent.examples = {
            [exampleOwners.get(existingContent) || `${requestKey}-1`]: {
              value: existingContent.example,
            },
          };
          delete existingContent.example;
        }
        existingContent.examples ??= {};
        existingContent.examples[requestKey] = {
          summary: savedRequest.name,
          value: content.example,
        };
      }
    }

    if (!operation.description) {
      operation.description =
        "This operation represents multiple saved requests. See x-saved-requests for each request's details.";
    }
  }

  return {
    openapi: "3.1.0",
    info: { title: "API Testing Platform collection", version: "1.0.0" },
    servers: [...servers.values()],
    paths,
  };
}
