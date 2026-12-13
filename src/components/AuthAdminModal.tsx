import React, { useState } from 'react';
import { Cloud, LockKeyhole, LogIn, ShieldCheck, User, X } from 'lucide-react';
import { signInWithGoogleAccount } from '../lib/firebase';
import { claimAdminAccount, loginAdminAccount } from '../lib/api';

interface Props {
  open: boolean;
  initialMode: 'admin' | 'customer';
  adminSetupRequired: boolean;
  onClose: () => void;
  onAdminSessionReady: (session: {
    token: string;
    email: string;
    name: string;
  }) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

export function GoogleBadgeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.8-5.4 3.8-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.8 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"
      />
      <path
        fill="#34A853"
        d="M3.5 7.4l3.2 2.3C7.5 7.8 9.6 6 12 6c1.8 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.3 14.6 2.4 12 2.4 8.2 2.4 4.9 4.5 3.5 7.4z"
      />
      <path
        fill="#FBBC05"
        d="M12 21.6c2.5 0 4.6-.8 6.2-2.3l-2.9-2.4c-.8.6-1.9 1-3.3 1-3.8 0-5.1-2.5-5.4-3.7l-3.2 2.5C4.9 19.5 8.2 21.6 12 21.6z"
      />
      <path
        fill="#4285F4"
        d="M21.2 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.4c-.3 1.4-1.2 2.4-2.1 3l2.9 2.4c1.7-1.6 3-4.1 3-7.7z"
      />
    </svg>
  );
}

export function AuthAdminModal({
  open,
  initialMode,
  adminSetupRequired,
  onClose,
  onAdminSessionReady,
  onNotify,
}: Props) {
  const [mode, setMode] = useState<'admin' | 'customer'>(initialMode);

  const [adminName, setAdminName] = useState('Store Admin');
  const [adminEmail, setAdminEmail] = useState('@ffpanel_store');
  const [adminPassword, setAdminPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  React.useEffect(() => {
    setMode(initialMode);
    setError('');
  }, [initialMode, open]);

  if (!open) return null;

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError('');
    try {
      const user = await signInWithGoogleAccount();
      onNotify(
        'success',
        'Signed in with Google',
        `Welcome ${user.displayName || user.email || ''}. Your data is synced with Cloud Firestore.`
      );
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (adminSetupRequired) {
        const res = await claimAdminAccount({
          email: adminEmail.trim(),
          password: adminPassword,
          displayName: adminName.trim() || 'Store Admin',
        });
        onAdminSessionReady({
          token: res.token,
          email: res.admin.email,
          name: res.admin.name,
        });
        onNotify(
          'success',
          'Admin account initialized',
          'Your server-side password hash is saved and admin dashboard is unlocked.'
        );
        onClose();
      } else {
        const res = await loginAdminAccount({
          email: adminEmail.trim(),
          password: adminPassword,
        });
        onAdminSessionReady({
          token: res.token,
          email: res.admin.email,
          name: res.admin.name,
        });
        onNotify('success', 'Admin signed in', `Welcome back, ${res.admin.name}.`);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#030207]/85 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-[#171020] border border-[#8742b1] p-6 sm:p-7 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close authentication dialog"
          className="absolute right-4 top-4 w-8 h-8 rounded-lg border border-[#3e2b50] text-[#d6c9e6] hover:text-white hover:border-[#b73cf2] grid place-items-center cursor-pointer"
        >
          <X size={17} />
        </button>

        <div className="flex gap-1.5 p-1 rounded-xl bg-[#0e0a16] border border-[#34214b] mb-5 mr-8">
          <button
            type="button"
            onClick={() => {
              setMode('customer');
              setError('');
            }}
            className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              mode === 'customer'
                ? 'ff-nav-active'
                : 'text-[#b5a7c7] hover:text-white'
            }`}
          >
            <User size={14} />
            Google Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('admin');
              setError('');
            }}
            className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              mode === 'admin'
                ? 'ff-nav-active'
                : 'text-[#b5a7c7] hover:text-white'
            }`}
          >
            <LockKeyhole size={14} />
            Admin Login
          </button>
        </div>

        {mode === 'admin' ? (
          <div>
            <p className="text-[11px] font-extrabold tracking-[2px] text-[#c45cff] uppercase">
              {adminSetupRequired ? 'FIRST-RUN ADMIN SETUP' : 'RESTRICTED AREA'}
            </p>
            <h2 id="auth-modal-title" className="font-display text-2xl font-bold mt-1 text-white">
              {adminSetupRequired ? 'Claim Admin Access' : 'Admin Dashboard Login'}
            </h2>
            <p className="text-xs text-[#9f93ad] mt-1.5 leading-relaxed">
              {adminSetupRequired
                ? 'Set your store administrator username and password once. Passwords are salted and hashed with scrypt on the server.'
                : 'Sign in with your administrator credentials or your authorized Google Admin account for full Cloud Firestore sync.'}
            </p>

            <form onSubmit={handleAdminSubmit} className="mt-5 space-y-3.5">
              {adminSetupRequired && (
                <div>
                  <label htmlFor="admin-display-name" className="block text-xs text-[#c9b7d7] mb-1.5">
                    Admin Name
                  </label>
                  <input
                    id="admin-display-name"
                    type="text"
                    required
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    placeholder="Store Owner"
                    className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>
              )}

              <div>
                <label htmlFor="admin-email-input" className="block text-xs text-[#c9b7d7] mb-1.5">
                  Admin Username
                </label>
                <input
                  id="admin-email-input"
                  type="text"
                  required
                  autoComplete="username"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="@ffpanel_store"
                  className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-tabular"
                />
              </div>

              <div>
                <label htmlFor="admin-pass-input" className="block text-xs text-[#c9b7d7] mb-1.5">
                  Admin Password {adminSetupRequired ? '(min. 8 characters)' : ''}
                </label>
                <input
                  id="admin-pass-input"
                  type="password"
                  required
                  minLength={adminSetupRequired ? 8 : 1}
                  autoComplete={adminSetupRequired ? 'new-password' : 'current-password'}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="ff-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              {error && (
                <p role="alert" className="text-xs text-[#ff6b86] bg-[#3a111c]/80 border border-[#ff496f]/40 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="ff-primary-btn w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck size={17} />
                {busy
                  ? 'Verifying...'
                  : adminSetupRequired
                    ? 'Create Admin Account & Enter'
                    : 'Sign In to Admin Panel'}
              </button>
            </form>

            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#34214b]" />
              <span className="text-[11px] text-[#8d7fa0]">or Firebase Google Auth</span>
              <div className="h-px flex-1 bg-[#34214b]" />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleSignIn}
              className="ff-secondary-btn w-full py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <GoogleBadgeIcon />
              Continue with Authorized Google Admin
            </button>
          </div>
        ) : (
          <div>
            <p className="text-[11px] font-extrabold tracking-[2px] text-[#c45cff] uppercase">
              FIREBASE GOOGLE AUTHENTICATION
            </p>
            <h2 id="auth-modal-title" className="font-display text-2xl font-bold mt-1 text-white">
              Sign Up or Sign In with Google
            </h2>
            <p className="text-xs text-[#9f93ad] mt-1.5 leading-relaxed">
              Sign in directly with your Google account. Your profile, UPI orders, verification statuses, and download history are stored in Cloud Firestore—nothing is erased when you sign out or switch devices.
            </p>

            <div className="mt-5 rounded-xl bg-[#100c18] border border-[#3e2b50] p-4 space-y-2.5 text-xs text-[#d6c9e6]">
              <div className="flex items-start gap-2.5">
                <Cloud size={16} className="text-[#c45cff] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white block">Permanent Cloud Backup</strong>
                  Log out anytime and sign back in on mobile or desktop with zero data loss.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <ShieldCheck size={16} className="text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white block">Instant 1-Tap Sign Up</strong>
                  New users are registered automatically via Google Authentication—no extra password needed.
                </span>
              </div>
            </div>

            {error && (
              <p role="alert" className="mt-4 text-xs text-[#ff6b86] bg-[#3a111c]/80 border border-[#ff496f]/40 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleSignIn}
              className="ff-primary-btn w-full mt-5 py-3.5 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2.5 cursor-pointer"
            >
              <GoogleBadgeIcon />
              {busy ? 'Connecting to Google...' : 'Continue with Google'}
            </button>

            <p className="mt-3 text-center text-[11px] text-[#8d7fa0] flex items-center justify-center gap-1.5">
              <LogIn size={12} />
              Secured by Google Firebase Authentication
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
