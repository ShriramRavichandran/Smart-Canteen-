import { useState } from 'react';
import { signInWithGoogle } from '../lib/firebase.ts';

interface SignInScreenProps {
  onSignedIn?: () => void;
}

export function SignInScreen({ onSignedIn }: SignInScreenProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
      onSignedIn?.();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Sign-in was cancelled or blocked. Please try again.';
      setError(msg.replace('Firebase: ', ''));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8F9] text-slate-900 flex flex-col">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Smart Canteen
          </span>
          <span className="hidden text-sm text-slate-500 sm:inline whitespace-nowrap shrink-0">
            Daily Sales Ledger · INR (₹)
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-6 py-12 lg:py-20">
        <div className="grid w-full grid-cols-1 items-stretch gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="flex flex-col justify-center lg:col-span-7">
            <h1 className="font-display text-[clamp(2rem,4vw,3.25rem)] font-bold leading-[1.1] tracking-tight text-slate-900">
              Run your canteen daily closing and profit ledger from any phone.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">
              Record daily food quantities against saved prices, keep historical margins intact when rates change, monitor low stock, and review clear profit breakdowns in Indian Rupees.
            </p>

            <div className="mt-8 grid grid-cols-1 gap-6 border-t border-slate-200 pt-8 sm:grid-cols-3">
              <div>
                <p className="font-mono text-sm font-semibold text-slate-900">01. Daily Closing</p>
                <p className="mt-1 text-sm text-slate-600">
                  Active items load automatically with zero quantity ready to fill in seconds.
                </p>
              </div>
              <div>
                <p className="font-mono text-sm font-semibold text-slate-900">02. Price History</p>
                <p className="mt-1 text-sm text-slate-600">
                  Revise selling or preparation costs without changing past sales totals.
                </p>
              </div>
              <div>
                <p className="font-mono text-sm font-semibold text-slate-900">03. Role Access</p>
                <p className="mt-1 text-sm text-slate-600">
                  Separate Owner, Manager, and Cashier permissions backed by an audit trail.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-center lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-8">
              <h2 className="font-display text-xl font-semibold text-slate-900">
                Sign in to your workspace
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Use your Google account to open your canteen ledger. New accounts automatically start as Owner.
              </p>

              {error && (
                <div
                  className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
                  role="alert"
                >
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={handleSignIn}
                disabled={loading}
                className="mt-6 flex min-h-[48px] w-full items-center justify-center gap-3 rounded-lg bg-[#0F5132] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#146C43] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5132] disabled:opacity-60"
              >
                <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                {loading ? 'Signing in...' : 'Continue with Google'}
              </button>

              <p className="mt-4 text-xs text-slate-500">
                Staff members invited by email automatically join their canteen with the assigned Manager or Cashier role.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
