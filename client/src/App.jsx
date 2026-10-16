import { useState } from "react";
import "./App.css";

function App() {
  const [method, setMethod] = useState("GET");
  const [url, setUrl] = useState("");
  const [response, setResponse] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const sendRequest = async () => {
    if (!url.trim()) {
      setError("Please enter an API URL.");
      setResponse(null);
      return;
    }

    setLoading(true);
    setError("");
    setResponse(null);

    try {
      const options = {
        method,
        headers: {
          Accept: "application/json",
        },
      };

      const result = await fetch(url, options);
      const contentType = result.headers.get("content-type");

      let data;

      if (contentType && contentType.includes("application/json")) {
        data = await result.json();
      } else {
        data = await result.text();
      }

      setResponse({
        status: result.status,
        statusText: result.statusText,
        data,
      });
    } catch (err) {
      setError(
        "Request failed. Check the API URL, internet connection, or CORS settings."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app">
      <h1>API Testing Platform</h1>
      <p className="subtitle">Test your APIs in one place.</p>

      <div className="request-box">
        <select
          value={method}
          onChange={(event) => setMethod(event.target.value)}
          aria-label="HTTP method"
        >
          <option value="GET">GET</option>
          <option value="POST">POST</option>
          <option value="PUT">PUT</option>
          <option value="DELETE">DELETE</option>
        </select>

        <input
          type="url"
          placeholder="Enter API URL"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          aria-label="API URL"
        />

        <button onClick={sendRequest} disabled={loading}>
          {loading ? "Sending..." : "Send Request"}
        </button>
      </div>

      {error && (
        <div className="error">
          <h3>Error</h3>
          <p>{error}</p>
        </div>
      )}

      {response && (
        <section className="response-box">
          <h2>Response</h2>

          <p>
            <strong>Status:</strong> {response.status}{" "}
            {response.statusText}
          </p>

          <h3>Response Body</h3>

          <pre>
            {typeof response.data === "string"
              ? response.data
              : JSON.stringify(response.data, null, 2)}
          </pre>
        </section>
      )}

      {!response && !error && (
        <p className="hint">
          Your API response will appear here.
        </p>
      )}
    </div>
  );
}

export default App;