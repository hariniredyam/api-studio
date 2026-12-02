import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { apiFetch, clearStoredAuth, getStoredAuthToken } from "./api";
import "./App.css";
import Topbar from "./Topbar";
import ApiTesting from "./pages/ApiTesting";
import Collections from "./pages/Collections";
import History from "./pages/History";
import Documentation from "./pages/Documentation";
import Login from "./pages/Login";
import Signup from "./pages/Signup";

const AUTH_USER_KEY = "api_testing_platform_user";

function getStoredUser() {
  try {
    const savedUser = localStorage.getItem(AUTH_USER_KEY);
    return savedUser ? JSON.parse(savedUser) : null;
  } catch {
    return null;
  }
}

function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(getStoredUser());
  const [token, setToken] = useState(getStoredAuthToken());

  useEffect(() => {
    if (user) {
      localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(AUTH_USER_KEY);
    }
  }, [user]);

  useEffect(() => {
    if (token) {
      localStorage.setItem("api_testing_platform_token", token);
      return;
    }

    localStorage.removeItem("api_testing_platform_token");
  }, [token]);

  useEffect(() => {
    const restoreUser = async () => {
      if (!token || !location.pathname || ["/login", "/signup"].includes(location.pathname)) {
        return;
      }

      try {
        const response = await apiFetch("/api/auth/me");
        if (!response.ok) {
          throw new Error("Session expired");
        }

        const payload = await response.json();
        if (payload.success && payload.user) {
          setUser(payload.user);
        }
      } catch {
        clearStoredAuth();
        setUser(null);
        setToken("");
      }
    };

    restoreUser();
  }, [token, location.pathname]);

  const handleLoginSuccess = ({ user: nextUser, token: nextToken }) => {
    setUser(nextUser || null);
    setToken(nextToken || "");
  };

  const handleLogout = () => {
    clearStoredAuth();
    setUser(null);
    setToken("");
    navigate("/login", { replace: true });
  };

  const showTopbar = !["/login", "/signup"].includes(location.pathname);

  return (
    <>
      {showTopbar && <Topbar user={user} onLogout={handleLogout} />}
      <Routes>
        <Route
          path="/"
          element={user ? <Navigate to="/api-testing" replace /> : <Navigate to="/login" replace />}
        />
        <Route
          path="/login"
          element={user ? <Navigate to="/api-testing" replace /> : <Login onLoginSuccess={handleLoginSuccess} />}
        />
        <Route
          path="/signup"
          element={user ? <Navigate to="/api-testing" replace /> : <Signup />}
        />
        <Route path="/api-testing" element={user ? <ApiTesting /> : <Navigate to="/login" replace />} />
        <Route path="/collections" element={user ? <Collections /> : <Navigate to="/login" replace />} />
        <Route path="/history" element={user ? <History /> : <Navigate to="/login" replace />} />
        <Route path="/documentation" element={user ? <Documentation /> : <Navigate to="/login" replace />} />
      </Routes>
    </>
  );
}

function App() {
  return (
    <HashRouter>
      <AppLayout />
    </HashRouter>
  );
}

export default App;
