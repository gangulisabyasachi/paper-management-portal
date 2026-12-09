'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [step, setStep] = useState(1); // 1 = request OTP, 2 = verify OTP & set password
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const res = await fetch('/api/portal/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not send reset code.');
      } else {
        setMessage(data.message);
        setStep(2);
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');

    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/portal/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to reset password.');
      } else {
        router.push('/portal/login?reset=1');
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '2rem 1.25rem',
        background:
          'radial-gradient(circle at top right, #e0e7ff 0%, #f4f6fb 48%, #ede9fe 100%)',
      }}
    >
      <div
        className="portal-card portal-reveal"
        style={{
          maxWidth: '460px',
          width: '100%',
          padding: '2.5rem',
          boxShadow: '0 25px 50px -12px rgba(15, 23, 42, 0.12)',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: '1.8rem' }}>
          <h1 style={{ fontSize: '1.55rem', fontWeight: 800, color: '#0f172a', letterSpacing: '-0.02em' }}>
            Reset Portal Password
          </h1>
          <p style={{ fontSize: '0.86rem', color: '#64748b', marginTop: '0.35rem' }}>
            {step === 1
              ? 'Enter your registered email to receive a 6-digit verification code.'
              : `Enter the 6-digit code sent to ${email} and choose a new password.`}
          </p>
        </div>

        {error && (
          <div className="portal-alert error" style={{ marginBottom: '1.15rem' }}>
            <span>{error}</span>
          </div>
        )}
        {message && (
          <div className="portal-alert success" style={{ marginBottom: '1.15rem' }}>
            <span>{message}</span>
          </div>
        )}

        {step === 1 ? (
          <form onSubmit={handleRequestOtp} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
            <div>
              <label className="portal-label">Registered Email Address</label>
              <input
                type="email"
                className="portal-input"
                placeholder="name@university.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className="portal-btn portal-btn-primary"
              disabled={loading}
              style={{ width: '100%', padding: '0.82rem' }}
            >
              {loading ? 'Sending Code...' : 'Send Reset OTP'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleResetPassword} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label className="portal-label">6-Digit OTP Code</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                className="portal-input"
                placeholder="123456"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
                style={{ letterSpacing: '0.3em', fontWeight: 700, textAlign: 'center', fontSize: '1.1rem' }}
              />
            </div>

            <div>
              <label className="portal-label">New Password (min 8 chars)</label>
              <input
                type="password"
                className="portal-input"
                placeholder="••••••••"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="portal-label">Confirm New Password</label>
              <input
                type="password"
                className="portal-input"
                placeholder="••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className="portal-btn portal-btn-primary"
              disabled={loading}
              style={{ width: '100%', padding: '0.82rem' }}
            >
              {loading ? 'Updating Password...' : 'Verify & Update Password'}
            </button>

            <button
              type="button"
              onClick={() => { setStep(1); setOtp(''); setError(''); setMessage(''); }}
              className="portal-btn portal-btn-outline"
              style={{ width: '100%' }}
            >
              Use Different Email / Resend
            </button>
          </form>
        )}

        <div style={{ marginTop: '1.5rem', textAlign: 'center', fontSize: '0.86rem', color: '#475569' }}>
          Remember your password?{' '}
          <Link href="/portal/login" style={{ color: '#4f46e5', fontWeight: 700, textDecoration: 'none' }}>
            Back to Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
