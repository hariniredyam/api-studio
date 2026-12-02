import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { apiFetch, readApiResponse } from "./api.js";
import "./Topbar.css";

function Topbar({ user, onLogout }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [savedRequests, setSavedRequests] = useState([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [compact, setCompact] = useState(
    () => localStorage.getItem("api_studio_compact") === "true",
  );

  useEffect(() => {
    document.documentElement.dataset.density = compact ? "compact" : "comfortable";
    localStorage.setItem("api_studio_compact", String(compact));
  }, [compact]);

  useEffect(() => {
    if (!searchOpen || savedRequests.length > 0) return undefined;
    let active = true;

    async function loadRequests() {
      try {
        const response = await apiFetch("/api/saved-requests");
        const payload = await readApiResponse(response);
        if (!response.ok || !payload.success) {
          throw new Error(payload.message || "Could not load saved requests.");
        }
        if (active) {
          setSavedRequests(payload.requests || []);
          setSearchError("");
        }
      } catch (error) {
        if (active) setSearchError(error.message);
      }
    }

    loadRequests();
    return () => {
      active = false;
    };
  }, [searchOpen, savedRequests.length]);

  const searchResults = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (!search) return [];
    return savedRequests
      .filter((request) =>
        `${request.name || ""} ${request.method || ""} ${request.url || ""} ${request.collection || ""}`
          .toLowerCase()
          .includes(search),
      )
      .slice(0, 7);
  }, [query, savedRequests]);

  function openRequest(request) {
    navigate("/api-testing", { state: { request } });
    setSearchOpen(false);
    setQuery("");
  }

  return (
    <header className="topbar">
      <Link className="topbar-brand" to="/api-testing" aria-label="API Studio workspace">
        <span className="topbar-brand-mark" aria-hidden="true">A</span>
        <span>API Studio</span>
      </Link>

      <Link className="topbar-workspace" to="/api-testing" aria-label="Current workspace">
        <span className="topbar-workspace-icon" aria-hidden="true">W</span>
        <span>My Workspace</span>
        <span className="topbar-workspace-chevron" aria-hidden="true">⌄</span>
      </Link>

      <nav className="topbar-nav" aria-label="Main navigation">
        <NavLink to="/api-testing">Workspace</NavLink>
        <NavLink to="/collections">Collections</NavLink>
        <NavLink to="/history">History</NavLink>
        <NavLink to="/documentation">APIs</NavLink>
      </nav>

      <div className="topbar-tools">
        <div className="topbar-search">
          <label className="sr-only" htmlFor="workspace-search">Search requests</label>
          <span aria-hidden="true">⌕</span>
          <input
            id="workspace-search"
            type="search"
            placeholder="Search requests"
            value={query}
            onFocus={() => setSearchOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value);
              setSearchOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setSearchOpen(false);
              if (event.key === "Enter" && searchResults[0]) {
                event.preventDefault();
                openRequest(searchResults[0]);
              }
            }}
          />
          {searchOpen && query.trim() && (
            <div className="topbar-search-results">
              {searchError ? (
                <p role="alert">{searchError}</p>
              ) : searchResults.length ? (
                searchResults.map((request) => (
                  <button
                    type="button"
                    key={request.id}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => openRequest(request)}
                  >
                    <span className={`topbar-search-method method-${(request.method || "GET").toLowerCase()}`}>
                      {request.method || "GET"}
                    </span>
                    <span className="topbar-search-result-copy">
                      <strong>{request.name}</strong>
                      <small>{request.url}</small>
                    </span>
                  </button>
                ))
              ) : (
                <p>No saved requests match “{query}”.</p>
              )}
            </div>
          )}
        </div>

        <div className="topbar-menu-wrap">
          <button
            type="button"
            className={`topbar-tool-button ${settingsOpen ? "active" : ""}`}
            onClick={() => {
              setSettingsOpen((open) => !open);
              setProfileOpen(false);
            }}
            aria-expanded={settingsOpen}
          >
            Settings
          </button>
          {settingsOpen && (
            <div className="topbar-popover topbar-settings-menu">
              <strong>Workspace settings</strong>
              <label>
                <input
                  type="checkbox"
                  checked={compact}
                  onChange={(event) => setCompact(event.target.checked)}
                />
                Compact layout
              </label>
            </div>
          )}
        </div>

        {user && (
          <div className="topbar-menu-wrap">
            <button
              type="button"
              className="topbar-profile-button"
              onClick={() => {
                setProfileOpen((open) => !open);
                setSettingsOpen(false);
              }}
              aria-expanded={profileOpen}
            >
              <span className="topbar-profile-avatar" aria-hidden="true">
                {(user.name || user.email || "U").slice(0, 1).toUpperCase()}
              </span>
              <span className="topbar-user-name">{user.name || user.email}</span>
              <span aria-hidden="true">⌄</span>
            </button>
            {profileOpen && (
              <div className="topbar-popover topbar-profile-menu">
                <strong>{user.name || "Account"}</strong>
                <small>{user.email}</small>
                <button type="button" onClick={onLogout}>Sign out</button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}

export default Topbar;
