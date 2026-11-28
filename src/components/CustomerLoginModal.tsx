import { FormEvent, useState } from 'react';
import { Check, LogOut, MapPin, Phone, UserCheck, X } from 'lucide-react';
import { WholesaleUser } from '../types';
import {
  authenticateWholesaleUser,
  loginCustomerByPhoneOrEmail,
} from '../lib/firebase';
import { BrandLogo } from './BrandLogo';

interface CustomerLoginModalProps {
  currentUser?: WholesaleUser | null;
  initialIdentifier?: string;
  onClose: () => void;
  onLoggedIn: (user: WholesaleUser) => void;
  onLogout?: () => void;
}

export function CustomerLoginModal({
  currentUser = null,
  initialIdentifier = '',
  onClose,
  onLoggedIn,
  onLogout,
}: CustomerLoginModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState(initialIdentifier);

  // Registration fields (saved to Admin Portal)
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [locationUrl, setLocationUrl] = useState('');
  const [locating, setLocating] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleQuickLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await loginCustomerByPhoneOrEmail(identifier);
    setLoading(false);

    if (res.ok && res.user) {
      onLoggedIn(res.user);
      return;
    }

    if (res.notFound) {
      const trimmed = identifier.trim();
      if (trimmed.includes('@')) {
        setEmail(trimmed);
      } else {
        setPhone(trimmed.replace(/\D/g, '').slice(-10));
      }
      setMode('register');
      setError(
        'No saved shop found yet. Fill your shop details once to save & log in.'
      );
      return;
    }

    setError(res.message || 'Unable to log in.');
  };

  const handleShareLocation = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationUrl(
          `https://maps.google.com/?q=${pos.coords.latitude.toFixed(
            6
          )},${pos.coords.longitude.toFixed(6)}`
        );
        setLocating(false);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleRegisterAndLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (shopName.trim().length < 2) {
      setError('Please enter your shop name (Dawr hming).');
      return;
    }
    if (address.trim().length < 3) {
      setError('Please enter your locality / Veng.');
      return;
    }

    setLoading(true);
    const res = await authenticateWholesaleUser({
      shopName,
      ownerName,
      phone,
      email,
      address,
      locationUrl,
    });
    setLoading(false);

    if (!res.ok || !res.user) {
      setError(res.message || 'Could not complete shopkeeper login.');
      return;
    }

    onLoggedIn(res.user);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#132B45]/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-login-title"
    >
      <div className="w-full max-w-md bg-white rounded-3xl border border-[#D5E0EC] p-6 shadow-xl space-y-4 my-auto">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[#132B45]">
            <BrandLogo className="w-9 h-9 shrink-0" />
            <div>
              <h2 id="customer-login-title" className="text-lg font-bold">
                Shopkeeper Login
              </h2>
              <p className="text-xs text-[#4E657E]">
                Sign in once — no need to re-enter details at checkout.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer login"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#4E657E] hover:bg-[#EAF2FA] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {currentUser && (
          <div className="rounded-xl border border-[#E5DAC1] bg-[#FAF5E9] p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#132B45] truncate">
                {currentUser.shopName}
              </p>
              <p className="text-[11px] text-[#4E657E] truncate">
                {currentUser.phone} · {currentUser.address}
              </p>
            </div>
            {onLogout && (
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onClose();
                }}
                className="min-h-[34px] px-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Log Out
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 p-1 bg-[#EAF0F6] rounded-xl">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
              mode === 'login'
                ? 'bg-white text-[#132B45] shadow-sm'
                : 'text-[#4E657E] hover:text-[#132B45]'
            }`}
          >
            Phone / Email Login
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
              mode === 'register'
                ? 'bg-white text-[#132B45] shadow-sm'
                : 'text-[#4E657E] hover:text-[#132B45]'
            }`}
          >
            New Shop Login
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="text-xs font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3.5 py-2.5"
          >
            {error}
          </p>
        )}

        {mode === 'login' ? (
          <form onSubmit={handleQuickLogin} className="space-y-4">
            <div>
              <label
                htmlFor="cust-login-id"
                className="block text-xs font-semibold text-[#132B45] mb-1.5"
              >
                Mobile Number or Email
              </label>
              <input
                id="cust-login-id"
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="10-digit phone or email"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45] focus:outline-none focus:ring-2 focus:ring-[#1D4B7A]/35"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Phone className="w-4 h-4" />
              {loading ? 'Signing In...' : 'Login with Phone / Email'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegisterAndLogin} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#132B45] mb-1">
                  Shop Name (Dawr Hming)
                </label>
                <input
                  type="text"
                  required
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="e.g. Liana Store"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#132B45] mb-1">
                  Owner Name (A Neitu)
                </label>
                <input
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Owner name"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#132B45] mb-1">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm font-mono text-[#132B45]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#132B45] mb-1">
                  Email (Optional)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="shop@example.com"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#132B45] mb-1">
                Veng / Delivery Address (Awmna Veng)
              </label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Veng, street, landmark"
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-sm text-[#132B45]"
              />
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={locationUrl}
                onChange={(e) => setLocationUrl(e.target.value)}
                placeholder="Optional GPS / Google Maps link"
                className="flex-1 min-h-[40px] px-3 rounded-xl border border-[#D5E0EC] bg-[#F6F9FC] text-xs text-[#132B45]"
              />
              <button
                type="button"
                disabled={locating}
                onClick={handleShareLocation}
                className="min-h-[40px] px-3 rounded-xl border border-[#D5E0EC] bg-white hover:bg-[#EAF2FA] text-xs font-semibold text-[#1D4B7A] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                {locationUrl ? (
                  <Check className="w-3.5 h-3.5 text-[#166534]" />
                ) : (
                  <MapPin className="w-3.5 h-3.5" />
                )}
                {locating ? 'GPS...' : 'GPS'}
              </button>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-[#1D4B7A] hover:bg-[#153A60] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <UserCheck className="w-4 h-4" />
              {loading ? 'Saving & Logging In...' : 'Save Shop & Login'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
