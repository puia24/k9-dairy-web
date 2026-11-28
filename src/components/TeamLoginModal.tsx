import { FormEvent, useState } from 'react';
import { Lock, X } from 'lucide-react';
import { TeamMember } from '../types';
import { authenticateTeamMember } from '../lib/firebase';
import { BrandLogo } from './BrandLogo';

interface TeamLoginModalProps {
  onClose: () => void;
  onAuthenticated: (member: TeamMember) => void;
}

export function TeamLoginModal({
  onClose,
  onAuthenticated,
}: TeamLoginModalProps) {
  const [teamId, setTeamId] = useState('');
  const [teamPin, setTeamPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const res = await authenticateTeamMember(teamId, teamPin);
    setLoading(false);

    if (!res.ok || !res.member) {
      setError(res.message || 'Invalid Admin or Staff credentials.');
      return;
    }

    onAuthenticated(res.member);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#132B45]/50 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="team-login-title"
    >
      <div className="w-full max-w-sm bg-white rounded-3xl border border-[#D5E0EC] p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-[#132B45]">
            <BrandLogo className="w-9 h-9 shrink-0" />
            <h2 id="team-login-title" className="text-lg font-bold">
              Admin &amp; Staff Portal
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close team login"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#4E657E] hover:bg-[#EAF2FA] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[#4E657E]">
          Restricted to registered K9 Dairy Delights Admins and Delivery Staff.
        </p>

        {error && (
          <p
            role="alert"
            className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3.5 py-2.5"
          >
            {error}
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label
              htmlFor="portal-team-id"
              className="block text-xs font-semibold text-[#132B45] mb-1"
            >
              Admin / Staff Email or Phone
            </label>
            <input
              id="portal-team-id"
              type="text"
              required
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
              placeholder="Registered email or phone"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
            />
          </div>

          <div>
            <label
              htmlFor="portal-team-pin"
              className="block text-xs font-semibold text-[#132B45] mb-1"
            >
              Personal PIN
            </label>
            <input
              id="portal-team-pin"
              type="password"
              inputMode="numeric"
              required
              value={teamPin}
              onChange={(e) =>
                setTeamPin(e.target.value.replace(/\D/g, '').slice(0, 6))
              }
              placeholder="Enter your PIN"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-mono text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            <Lock className="w-4 h-4" />
            {loading ? 'Verifying...' : 'Open Operations Panel'}
          </button>
        </form>
      </div>
    </div>
  );
}
