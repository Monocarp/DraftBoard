"use client";

import { useState } from "react";
import Link from "next/link";
import { registerUser } from "../actions";

const inputClass =
  "w-full border border-rule bg-paper-light px-3 py-2.5 font-serif text-base text-ink placeholder:text-faint transition-colors focus:border-ink focus:outline-none";

export default function RegisterPage() {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    const result = await registerUser(formData);

    if (result?.error) {
      setError(result.error);
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <div className="mx-auto w-full max-w-sm">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">The Draft Board</p>
        <h1 className="mt-2.5 font-serif text-[40px] font-normal leading-none tracking-[-0.02em] text-ink">
          Create account
        </h1>

        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <div>
            <label htmlFor="email" className="label-caps mb-1.5 block text-[11px] text-muted">
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              className={inputClass}
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label htmlFor="password" className="label-caps mb-1.5 block text-[11px] text-muted">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              className={inputClass}
              placeholder="••••••••"
            />
          </div>

          <div>
            <label htmlFor="confirmPassword" className="label-caps mb-1.5 block text-[11px] text-muted">
              Confirm Password
            </label>
            <input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              className={inputClass}
              placeholder="••••••••"
            />
          </div>

          {error && (
            <p role="alert" className="font-serif text-[15px] text-accent">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="label-caps w-full bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50 disabled:hover:bg-ink"
          >
            {loading ? "Creating account..." : "Create Account"}
          </button>
        </form>

        <p className="mt-6 border-t border-rule pt-4 font-serif text-[15px] italic text-muted">
          Already have an account?{" "}
          <Link
            href="/login"
            className="not-italic text-ink underline decoration-rule underline-offset-2 transition-colors hover:text-accent hover:decoration-accent"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
