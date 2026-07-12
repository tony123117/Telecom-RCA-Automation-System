import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Login" }] }),
  component: LoginPage,
});

function LoginPage() {
  const { login, signUp, resetPassword, isAuthenticated, loading } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSignUp, setIsSignUp] = useState(false);
  const [showReset, setShowReset] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  if (loading) return <div className="flex min-h-screen items-center justify-center">Loading...</div>;
  if (isAuthenticated) {
    navigate({ to: "/" });
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const fn = isSignUp ? signUp : login;
    const { error } = await fn(email, password);
    if (error) setError(error);
    else if (!isSignUp) navigate({ to: "/" });
    else setError("Check your email for the confirmation link.");
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetSent(false);
    if (!email.trim()) { setError("Enter your email address."); return; }
    const { error } = await resetPassword(email);
    if (error) setError(error);
    else setResetSent(true);
  };

  if (showReset) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center px-4">
        <div className="w-full max-w-sm">
          <h1 className="mb-6 text-2xl font-bold text-center">Reset Password</h1>
          {resetSent ? (
            <div className="text-center space-y-4">
              <p className="text-sm text-muted-foreground">
                Check your email for the password reset link.
              </p>
              <button onClick={() => { setShowReset(false); setResetSent(false); setError(null); }}
                className="text-sm underline hover:text-foreground">Back to Login</button>
            </div>
          ) : (
            <form onSubmit={handleReset} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Email</label>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
              </div>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <button type="submit"
                className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                Send Reset Link
              </button>
              <p className="text-center">
                <button type="button" onClick={() => { setShowReset(false); setError(null); }}
                  className="text-sm text-muted-foreground underline hover:text-foreground">
                  Back to Login
                </button>
              </p>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <h1 className="mb-6 text-2xl font-bold text-center">{isSignUp ? "Sign Up" : "Login"}</h1>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
          </div>
          {!isSignUp && (
            <p className="text-right -mt-2">
              <button type="button" onClick={() => { setShowReset(true); setError(null); }}
                className="text-xs text-muted-foreground underline hover:text-foreground">
                Forgot password?
              </button>
            </p>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <button type="submit"
            className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            {isSignUp ? "Sign Up" : "Login"}
          </button>
        </form>
        <p className="mt-4 text-center text-sm text-muted-foreground">
          {isSignUp ? "Already have an account? " : "Don't have an account? "}
          <button onClick={() => { setIsSignUp(!isSignUp); setError(null); }}
            className="underline hover:text-foreground">{isSignUp ? "Login" : "Sign Up"}</button>
        </p>
      </div>
    </div>
  );
}
