import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Provider } from "@/components/ui/provider";
import Login from "./pages/Login.tsx";
import Register from "./pages/Register.tsx";
import Home from "./pages/Home.tsx";
import Profile from "./pages/Profile.tsx";
import Judol from "./pages/Judol.tsx";
import { Toaster } from "./components/ui/toaster.tsx";

// GuestOnly: halaman login/register hanya untuk yang belum login.
// Kalau token sudah ada, langsung lempar ke /profile.
function GuestOnly({ children }: { children: ReactNode }) {
  const isLogin = Boolean(
    localStorage.getItem("pkl_token") || sessionStorage.getItem("pkl_token"),
  );
  return isLogin ? <Navigate to="/profile" replace /> : children;
}

// RequireAuth: halaman judol/profile hanya untuk yang sudah login.
// Kalau token tidak ada, langsung lempar ke /login.
function RequireAuth({ children }: { children: ReactNode }) {
  const isLogin = Boolean(
    localStorage.getItem("pkl_token") || sessionStorage.getItem("pkl_token"),
  );
  return isLogin ? children : <Navigate to="/login" replace />;
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Provider defaultTheme="light">
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route
            path="/login"
            element={
              <GuestOnly>
                <Login />
              </GuestOnly>
            }
          />
          <Route
            path="/register"
            element={
              <GuestOnly>
                <Register />
              </GuestOnly>
            }
          />
          <Route
            path="/profile"
            element={
              <RequireAuth>
                <Profile />
              </RequireAuth>
            }
          />
          <Route
            path="/judol"
            element={
              <RequireAuth>
                <Judol />
              </RequireAuth>
            }
          />
        </Routes>
      </BrowserRouter>
      <Toaster />
    </Provider>
  </StrictMode>,
);
