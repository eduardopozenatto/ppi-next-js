"use client";

import { Button } from "@/components/Button/Button";

export interface AuthFormFooterProps {
  loading?: boolean;
  error?: string | null;
}

export function AuthFormFooter({
  loading = false,
  error = null,
}: AuthFormFooterProps) {
  return (
    <div className="flex w-full flex-col gap-3">
      {error && (
        <p
          id="login-error"
          role="alert"
          className="w-full rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-800 [html.dark_&]:border-red-400/40 [html.dark_&]:bg-red-950/40 [html.dark_&]:text-red-200"
        >
          {error}
        </p>
      )}
      <Button
        type="submit"
        variant="primary"
        className="w-full bg-sky-800 font-semibold hover:translate-y-0 hover:bg-sky-900 [html.dark_&]:bg-sky-300 [html.dark_&]:text-slate-950 [html.dark_&]:hover:bg-sky-200"
        disabled={loading}
      >
        {loading ? "Entrando…" : "Entrar"}
      </Button>
    </div>
  );
}
