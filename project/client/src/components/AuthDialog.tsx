import { trpc } from "@/lib/trpc";
import { ArrowRight, X } from "lucide-react";
import { FormEvent, useState } from "react";

export function AuthDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const utils = trpc.useUtils();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const loginMutation = trpc.auth.login.useMutation({
    onSuccess: async user => {
      utils.auth.me.setData(undefined, user);
      await utils.auth.me.invalidate();
      onClose();
    },
    onError: err => setError(err.message || "Could not sign in."),
  });

  const registerMutation = trpc.auth.register.useMutation({
    onSuccess: async user => {
      utils.auth.me.setData(undefined, user);
      await utils.auth.me.invalidate();
      onClose();
    },
    onError: err => setError(err.message || "Could not create account."),
  });

  if (!open) return null;

  const isPending = loginMutation.isPending || registerMutation.isPending;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (mode === "login") {
      loginMutation.mutate({ email, password });
    } else {
      registerMutation.mutate({ email, password, name: name || undefined });
    }
  };

  return (
    <div className="auth-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title">
      <div className="auth-modal-card">
        <div className="auth-modal-head">
          <div>
            <span className="eyebrow">{mode === "login" ? "ACCOUNT ACCESS" : "NEW ACCOUNT"}</span>
            <h2 id="auth-modal-title">{mode === "login" ? "Sign in to DemandIQ" : "Create your DemandIQ account"}</h2>
          </div>
          <button type="button" className="button button-icon" onClick={onClose} aria-label="Close sign in dialog">
            <X size={16} />
          </button>
        </div>

        <form className="auth-modal-form" onSubmit={submit}>
          {mode === "register" && (
            <label>
              <span>Name (optional)</span>
              <input
                type="text"
                maxLength={120}
                value={name}
                onChange={event => setName(event.target.value)}
                placeholder="Alex Morgan"
              />
            </label>
          )}
          <label>
            <span>Email address</span>
            <input
              required
              type="email"
              maxLength={320}
              value={email}
              onChange={event => setEmail(event.target.value)}
              placeholder="you@company.com"
            />
          </label>
          <label>
            <span>Password</span>
            <input
              required
              type="password"
              minLength={6}
              maxLength={128}
              value={password}
              onChange={event => setPassword(event.target.value)}
              placeholder="At least 6 characters"
            />
          </label>
          {error && <div className="auth-modal-error" role="alert">{error}</div>}
          <button className="button button-primary auth-modal-submit" type="submit" disabled={isPending}>
            {isPending ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
            <ArrowRight size={15} />
          </button>
        </form>

        <div className="auth-modal-switch">
          {mode === "login" ? (
            <>
              <span>Need an account?</span>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setMode("register");
                  setError("");
                }}
              >
                Create account
              </button>
            </>
          ) : (
            <>
              <span>Already have an account?</span>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setMode("login");
                  setError("");
                }}
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
