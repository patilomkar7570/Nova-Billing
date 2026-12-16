import { useState, type FormEvent } from 'react';
import { Lock, Mail, User, ShieldCheck, Loader2 } from 'lucide-react';
import type { AuthUser } from '../../shared/types';
import { api, ApiError } from '../lib/api';

interface AuthScreenProps {
  hasUsers: boolean;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthScreen({ hasUsers, onAuthenticated }: AuthScreenProps) {
  const [email, setEmail] = useState(hasUsers ? '' : 'billing@example.com');
  const [name, setName] = useState('Admin User');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!hasUsers && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = hasUsers
        ? await api.login({ email, password })
        : await api.setupOwner({ email, name, password });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-xl shadow-lg border border-slate-200 overflow-hidden">
        <div className="bg-[#0D1B3D] px-6 py-6 text-white flex items-center gap-4 border-b-4 border-[#D4AF5A]">
          <img
            src="/logo.png"
            alt="Apex Realty"
            className="w-14 h-14 object-contain rounded bg-white p-1 shrink-0"
          />
          <div>
            <h1 className="text-lg font-bold tracking-wide">APEX REALTY</h1>
            <p className="text-xs text-[#D4AF5A] font-medium">Your Business Tagline</p>
            <p className="text-[11px] text-slate-300 mt-0.5">Invoice &amp; Billing Portal</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {hasUsers ? 'Sign in to Billing' : 'Set Up Owner Account'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {hasUsers
                ? 'Enter your credentials to access invoices and templates.'
                : 'Create your protected owner account to secure business and customer invoices.'}
            </p>
          </div>

          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">{error}</div>
          )}

          {!hasUsers && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Owner Name</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D1B3D]/20 focus:border-[#0D1B3D]"
                  placeholder="Admin User"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D1B3D]/20 focus:border-[#0D1B3D]"
                placeholder="you@example.com"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                minLength={6}
                autoComplete={hasUsers ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D1B3D]/20 focus:border-[#0D1B3D]"
                placeholder="Minimum 6 characters"
              />
            </div>
          </div>

          {!hasUsers && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Confirm Password</label>
              <div className="relative">
                <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D1B3D]/20 focus:border-[#0D1B3D]"
                  placeholder="Re-enter password"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-[#0D1B3D] hover:bg-[#152857] text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {hasUsers ? 'Sign In' : 'Create Account & Continue'}
          </button>
        </form>
      </div>
    </div>
  );
}
