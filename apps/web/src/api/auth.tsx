import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, V1, get, post } from "./client";

type Status = "loading" | "authed" | "anon" | "unreachable";

interface AuthValue {
  status: Status;
  requestCode: (email: string) => Promise<{ delivery: string; demoNotice?: string }>;
  verify: (email: string, code: string) => Promise<void>;
  demoSession: () => Promise<{ banner: string }>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const qc = useQueryClient();

  const refresh = useCallback(async () => {
    try {
      await get(`${V1}/me/consent`);
      setStatus("authed");
    } catch (e) {
      if (e instanceof ApiError && e.code === "NETWORK_UNREACHABLE") setStatus("unreachable");
      else setStatus("anon");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo<AuthValue>(
    () => ({
      status,
      refresh,
      requestCode: async (email) => {
        const r = await post<{ delivery: string; demo_stub_notice?: string }>(`${V1}/auth/magic-link`, { email });
        return { delivery: r.delivery, demoNotice: r.demo_stub_notice };
      },
      verify: async (email, code) => {
        await post(`${V1}/auth/verify`, { email, code });
        qc.clear();
        await refresh();
      },
      demoSession: async () => {
        const r = await post<{ banner: string }>(`/dev/demo-session`);
        qc.clear();
        await refresh();
        return { banner: r.banner };
      },
      signOut: async () => {
        try {
          await post(`${V1}/auth/logout`);
        } finally {
          qc.clear();
          setStatus("anon");
        }
      }
    }),
    [status, refresh, qc]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
