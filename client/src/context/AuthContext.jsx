import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api } from "../services/api";

const AuthContext = createContext(null);

function storedUser() {
  try {
    const user = JSON.parse(localStorage.getItem("gradesense_user") || "null");
    if (localStorage.getItem("gradesense_token") && ["admin", "teacher", "student"].includes(user?.role)) return user;
  } catch {}
  localStorage.removeItem("gradesense_token");
  localStorage.removeItem("gradesense_user");
  return null;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(storedUser);

  useEffect(() => {
    if (!localStorage.getItem("gradesense_token")) return;
    let active = true;
    api.me()
      .then((data) => active && updateUser(data.user))
      .catch((error) => {
        if (active && [401, 403].includes(error.status)) {
          localStorage.removeItem("gradesense_token");
          localStorage.removeItem("gradesense_user");
          setUser(null);
        }
      });
    return () => { active = false; };
  }, []);

  async function login(credentials) {
    const data = await api.login(credentials);
    localStorage.setItem("gradesense_token", data.token);
    localStorage.setItem("gradesense_user", JSON.stringify(data.user));
    setUser(data.user);
    return data;
  }

  async function register(payload) {
    return api.register(payload);
  }

  function updateUser(nextUser) {
    localStorage.setItem("gradesense_user", JSON.stringify(nextUser));
    setUser(nextUser);
  }

  async function logout() {
    try {
      // Keep the credential available until the API has received the revocation request.
      await api.logout();
    } catch (error) {
      if (error.status !== 401) window.alert("Server logout failed. A copied session token may still be active.");
    } finally {
      localStorage.removeItem("gradesense_token");
      localStorage.removeItem("gradesense_user");
      setUser(null);
    }
  }

  const value = useMemo(() => ({ user, login, register, logout, updateUser }), [user]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
