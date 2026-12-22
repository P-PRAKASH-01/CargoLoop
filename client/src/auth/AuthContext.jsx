import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  apiRequest,
  setUnauthorizedHandler
} from "../lib/api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");

  const clearLocalSession = useCallback(() => {
    setUser(null);
    setLoading(false);
  }, []);

  const logout = useCallback(async () => {
    await apiRequest("/auth/logout", { method: "POST" });
    clearLocalSession();
  }, [clearLocalSession]);

  useEffect(() => {
    setUnauthorizedHandler(clearLocalSession);
    let active = true;
    const controller = new AbortController();
    apiRequest("/auth/me", { signal: controller.signal })
      .then(({ user: currentUser }) => {
        if (active) {
          setUser(currentUser);
          setSessionError("");
        }
      })
      .catch((error) => {
        if (active && error.status !== 401) {
          setSessionError(error.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
      setUnauthorizedHandler(() => {});
    };
  }, [clearLocalSession]);

  const authenticate = useCallback(async (endpoint, credentials) => {
    const { user: authenticatedUser } = await apiRequest(endpoint, {
      method: "POST",
      body: credentials
    });
    setUser(authenticatedUser);
    setSessionError("");
    return authenticatedUser;
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    sessionError,
    login: (credentials) => authenticate("/auth/login", credentials),
    register: (credentials) => authenticate("/auth/register", credentials),
    logout
  }), [user, loading, sessionError, authenticate, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
