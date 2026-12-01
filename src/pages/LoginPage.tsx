import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Eye, EyeOff, KeyRound, Mail, ShieldCheck, ArrowLeft } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import {
  clearUserSession,
  completeForgotPasswordReset,
  getCurrentUserSession,
  loginWithEmailPassword,
  sendForgotPasswordEmailOtp,
  sendQuickLoginOtp,
  setCurrentUserSession,
  UserSession,
  verifyForgotPasswordOtp,
  verifyQuickLoginOtp,
} from '../services/auth';
import { normalizeOtpDigits } from '../services/waitlist';
import { OtpInput } from '../components/OtpInput';
import { Button } from '../components/Button';

type LoginTab = 'password' | 'otp';
type AuthView = 'login' | 'forgot_email' | 'forgot_verify' | 'forgot_reset' | 'forgot_success';

export const LoginPage: React.FC = () => {
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [authView, setAuthView] = useState<AuthView>('login');
  const [loginTab, setLoginTab] = useState<LoginTab>('password');

  // Password login state
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // OTP quick login state
  const [otpStep, setOtpStep] = useState<'identifier' | 'otp'>('identifier');
  const [identifier, setIdentifier] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [targetEmail, setTargetEmail] = useState('');
  const [otpValues, setOtpValues] = useState<string[]>(['', '', '', '', '', '']);

  // Forgot password state (Gmail OTP verification -> new password)
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMaskedEmail, setForgotMaskedEmail] = useState('');
  const [forgotOtpToken, setForgotOtpToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);
  const [resetSession, setResetSession] = useState<UserSession | null>(null);

  // Shared UI states
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [resendCountdown, setResendCountdown] = useState(0);

  useEffect(() => {
    const session = getCurrentUserSession();
    if (session && authView === 'login') {
      navigate('/dashboard', { replace: true });
    }
  }, [navigate, authView]);

  useEffect(() => {
    if (resendCountdown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCountdown]);

  const resetMessages = () => {
    setErrorMsg('');
    setStatusMsg('');
  };

  // =========================================================================
  // 1. REAL EMAIL + PASSWORD LOGIN
  // =========================================================================
  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    resetMessages();
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg(t('অনুগ্রহ করে আপনার সঠিক ইমেইল ঠিকানা লিখুন।', 'Please enter a valid email address.'));
      return;
    }

    if (!passwordInput) {
      setErrorMsg(t('অনুগ্রহ করে আপনার পাসওয়ার্ড লিখুন।', 'Please enter your password.'));
      return;
    }

    setLoading(true);
    try {
      const res = await loginWithEmailPassword(cleanEmail, passwordInput);
      if (!res.success || !res.session) {
        setErrorMsg(res.error || t('ইমেইল বা পাসওয়ার্ড সঠিক নয়।', 'Invalid email or password.'));
        return;
      }

      setPasswordInput('');
      navigate('/dashboard', { replace: true });
    } catch {
      setErrorMsg(t('লগইন করার সময় নেটওয়ার্ক ত্রুটি হয়েছে।', 'Network error while signing in.'));
    } finally {
      setLoading(false);
    }
  };

  // =========================================================================
  // 2. OTP QUICK LOGIN (Phone / Email)
  // =========================================================================
  const handleSendQuickOtp = async (e: React.FormEvent | React.MouseEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!identifier.trim()) {
      setErrorMsg(t('অনুগ্রহ করে আপনার নিবন্ধিত ইমেইল বা ফোন নম্বর লিখুন।', 'Please enter your registered email or phone number.'));
      return;
    }

    const isResend = otpStep === 'otp';
    if (isResend && resendCountdown > 0) return;

    setLoading(true);
    resetMessages();

    try {
      const res = await sendQuickLoginOtp(identifier.trim());
      if (!res.success) {
        setErrorMsg(res.error || t('কোড পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।', 'Could not send verification code.'));
        return;
      }

      setMaskedEmail(res.maskedEmail || 'your email');
      setTargetEmail(res.targetEmail || '');
      setOtpValues(['', '', '', '', '', '']);
      setOtpStep('otp');
      setResendCountdown(60);
      if (isResend) {
        setStatusMsg(t('আপনার ইমেইলে নতুন একটি ৬-ডিজিটের কোড পাঠানো হয়েছে।', 'A fresh 6-digit code has been sent to your email.'));
      }
    } catch {
      setErrorMsg(t('নেটওয়ার্ক ত্রুটি। অনুগ্রহ করে আবার চেষ্টা করুন।', 'Network error. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyQuickOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    const fullCode = normalizeOtpDigits(otpValues.join(''));
    if (fullCode.length !== 6) {
      setErrorMsg(t('অনুগ্রহ করে ৬-ডিজিটের ভেরিফিকেশন কোড সম্পূর্ণ করুন।', 'Please complete the 6-digit verification code.'));
      return;
    }

    setLoading(true);
    resetMessages();

    try {
      const res = await verifyQuickLoginOtp(identifier.trim(), fullCode, targetEmail || undefined);
      if (!res.success || !res.session) {
        setErrorMsg(res.error || t('ভুল ভেরিফিকেশন কোড।', 'Invalid verification code.'));
        return;
      }

      navigate('/dashboard', { replace: true });
    } catch {
      setErrorMsg(t('যাচাইকরণে ত্রুটি হয়েছে।', 'Verification error occurred.'));
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (index: number, val: string) => {
    const cleaned = normalizeOtpDigits(val);
    setErrorMsg('');

    if (cleaned.length > 1) {
      const slice = cleaned.slice(0, 6).split('');
      const nextValues = ['', '', '', '', '', ''];
      slice.forEach((ch, idx) => {
        nextValues[idx] = ch;
      });
      setOtpValues(nextValues);
      const focusIdx = Math.min(slice.length, 5);
      document.getElementById(`login-otp-${focusIdx}`)?.focus();
      return;
    }

    const digit = cleaned.slice(-1);
    const nextValues = [...otpValues];
    nextValues[index] = digit;
    setOtpValues(nextValues);

    if (digit && index < 5) {
      const nextInput = document.getElementById(`login-otp-${index + 1}`);
      nextInput?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpValues[index] && index > 0) {
      const prevInput = document.getElementById(`login-otp-${index - 1}`);
      prevInput?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = normalizeOtpDigits(e.clipboardData.getData('text')).slice(0, 6);
    if (!pasted) return;
    setErrorMsg('');
    const nextValues = ['', '', '', '', '', ''];
    pasted.split('').forEach((ch, idx) => {
      nextValues[idx] = ch;
    });
    setOtpValues(nextValues);
    const focusIdx = Math.min(pasted.length, 5);
    document.getElementById(`login-otp-${focusIdx}`)?.focus();
  };

  // =========================================================================
  // 3. FORGOT PASSWORD VIA GMAIL OTP VERIFICATION
  // =========================================================================
  const openForgotPassword = () => {
    resetMessages();
    setForgotEmail(emailInput.trim() || (identifier.includes('@') ? identifier.trim() : ''));
    setForgotOtpToken('');
    setNewPassword('');
    setConfirmNewPassword('');
    setAuthView('forgot_email');
  };

  const handleSendForgotOtp = async (e: React.FormEvent | React.MouseEvent) => {
    e.preventDefault();
    if (loading) return;

    const isResend = authView === 'forgot_verify';
    if (isResend && resendCountdown > 0) return;

    resetMessages();
    const cleanEmail = forgotEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg(t('অনুগ্রহ করে আপনার নিবন্ধিত জিমেইল / ইমেইল ঠিকানা লিখুন।', 'Please enter your registered Gmail / email address.'));
      return;
    }

    setLoading(true);
    try {
      const res = await sendForgotPasswordEmailOtp(cleanEmail);
      if (!res.success) {
        setErrorMsg(res.error || t('ভেরিফিকেশন কোড পাঠানো সম্ভব হয়নি।', 'Could not send verification code.'));
        return;
      }

      setForgotMaskedEmail(res.maskedEmail || cleanEmail);
      setForgotOtpToken('');
      setAuthView('forgot_verify');
      setResendCountdown(60);
      if (isResend) {
        setStatusMsg(t('আপনার জিমেইলে নতুন একটি ৬-ডিজিটের কোড পাঠানো হয়েছে।', 'A fresh 6-digit code has been sent to your Gmail.'));
      }
    } catch {
      setErrorMsg(t('নেটওয়ার্ক ত্রুটি। অনুগ্রহ করে আবার চেষ্টা করুন।', 'Network error. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyForgotOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    resetMessages();
    const cleanOtp = normalizeOtpDigits(forgotOtpToken);
    if (cleanOtp.length !== 6) {
      setErrorMsg(t('অনুগ্রহ করে ৬-ডিজিটের ভেরিফিকেশন কোড লিখুন।', 'Please enter the 6-digit verification code.'));
      return;
    }

    setLoading(true);
    try {
      const res = await verifyForgotPasswordOtp(forgotEmail, cleanOtp);
      if (!res.success) {
        setErrorMsg(res.error || t('ভুল বা মেয়াদোত্তীর্ণ ভেরিফিকেশন কোড।', 'Invalid or expired verification code.'));
        return;
      }

      setAuthView('forgot_reset');
      setStatusMsg(t('জিমেইল যাচাই সফল হয়েছে। এখন নতুন পাসওয়ার্ড সেট করুন।', 'Gmail verified! Now set your new password.'));
    } catch {
      setErrorMsg(t('কোড যাচাইয়ে ত্রুটি হয়েছে।', 'Error verifying code.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    resetMessages();
    if (newPassword.length < 6) {
      setErrorMsg(t('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'New password must be at least 6 characters.'));
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setErrorMsg(t('নতুন পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মিলছে না।', 'New password and confirm password do not match.'));
      return;
    }

    setLoading(true);
    try {
      const res = await completeForgotPasswordReset(forgotEmail, newPassword);
      if (!res.success) {
        setErrorMsg(res.error || t('পাসওয়ার্ড পরিবর্তন করা সম্ভব হয়নি।', 'Failed to update password.'));
        return;
      }

      setNewPassword('');
      setConfirmNewPassword('');
      setResetSession(res.session || null);
      setEmailInput(forgotEmail.trim().toLowerCase());
      setAuthView('forgot_success');
    } catch {
      setErrorMsg(t('সার্ভারে ত্রুটি হয়েছে। আবার চেষ্টা করুন।', 'Server error. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleGoToDashboardAfterReset = () => {
    if (resetSession) {
      setCurrentUserSession(resetSession);
    }
    navigate('/dashboard', { replace: true });
  };

  const handleReturnToPasswordLogin = async () => {
    await clearUserSession();
    setResetSession(null);
    resetMessages();
    setPasswordInput('');
    setLoginTab('password');
    setAuthView('login');
    setStatusMsg(t('নতুন পাসওয়ার্ড সেট হয়েছে। এখন ইমেইল ও নতুন পাসওয়ার্ড দিয়ে লগইন করুন।', 'Password updated. Sign in with your email and new password.'));
  };

  return (
    <main id="main-content" className="py-12 md:py-20 bg-[#fbf9ef] text-[#171412] min-h-[85vh] flex items-center justify-center">
      <div className="specimen-container max-w-md w-full px-4">
        {/* Back Link */}
        <div className="mb-6">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-[13px] font-extrabold text-[#813502] hover:text-[#ff7722]"
          >
            ← {t('হোম পেইজে ফিরুন', 'Back to Home')}
          </Link>
        </div>

        <div className="rounded-[24px] bg-[#f2f0e7] border border-[#171412] p-6 sm:p-8 shadow-[4px_4px_0px_#171412]">
          {/* Header */}
          <div className="text-center mb-6">
            {authView === 'login' ? (
              <>
                <h1 className="font-display text-[26px] sm:text-[30px] font-extrabold text-[#171412] leading-tight">
                  {t('অ্যাকাউন্টে লগইন করুন', 'Sign In to Account')}
                </h1>
                <p className="text-[13px] text-[#171412]/75 mt-1.5 font-medium">
                  {loginTab === 'password'
                    ? t('রেজিস্ট্রেশনকৃত ইমেইল ও পাসওয়ার্ড দিয়ে প্রবেশ করুন।', 'Sign in with your registered email and password.')
                    : otpStep === 'identifier'
                    ? t('রেজিস্ট্রেশনকৃত ইমেইল বা ফোন নম্বর দিয়ে OTP কোড নিন।', 'Enter your registered email or phone to receive an OTP code.')
                    : t(`কোডটি পাঠানো হয়েছে: ${maskedEmail}`, `Verification code sent to: ${maskedEmail}`)}
                </p>
              </>
            ) : authView === 'forgot_email' ? (
              <>
                <div className="w-12 h-12 rounded-xl bg-[#ff7722]/15 border border-[#171412]/15 text-[#813502] flex items-center justify-center mx-auto mb-3">
                  <Mail size={22} />
                </div>
                <h1 className="font-display text-[24px] sm:text-[28px] font-extrabold text-[#171412] leading-tight">
                  {t('পাসওয়ার্ড রিসেট করুন', 'Reset Password')}
                </h1>
                <p className="text-[13px] text-[#171412]/75 mt-1.5 font-medium">
                  {t('আপনার নিবন্ধিত জিমেইল / ইমেইল ঠিকানা দিন। আমরা ৬-ডিজিটের কোড পাঠাব।', 'Enter your registered Gmail / email to receive a 6-digit verification code.')}
                </p>
              </>
            ) : authView === 'forgot_verify' ? (
              <>
                <div className="w-12 h-12 rounded-xl bg-[#059669]/15 border border-[#059669]/30 text-[#059669] flex items-center justify-center mx-auto mb-3">
                  <ShieldCheck size={22} />
                </div>
                <h1 className="font-display text-[24px] sm:text-[28px] font-extrabold text-[#171412] leading-tight">
                  {t('জিমেইল ভেরিফিকেশন', 'Gmail Verification')}
                </h1>
                <p className="text-[13px] text-[#171412]/75 mt-1.5 font-medium">
                  {t(`কোড পাঠানো হয়েছে: ${forgotMaskedEmail}`, `Verification code sent to: ${forgotMaskedEmail}`)}
                </p>
              </>
            ) : authView === 'forgot_reset' ? (
              <>
                <div className="w-12 h-12 rounded-xl bg-[#059669]/15 border border-[#059669]/30 text-[#059669] flex items-center justify-center mx-auto mb-3">
                  <KeyRound size={22} />
                </div>
                <h1 className="font-display text-[24px] sm:text-[28px] font-extrabold text-[#171412] leading-tight">
                  {t('নতুন পাসওয়ার্ড সেট করুন', 'Set New Password')}
                </h1>
                <p className="text-[13px] text-[#171412]/75 mt-1.5 font-medium">
                  {t('আপনার অ্যাকাউন্টের জন্য কমপক্ষে ৬ অক্ষরের নতুন পাসওয়ার্ড দিন।', 'Create a new password with at least 6 characters.')}
                </p>
              </>
            ) : (
              <>
                <div className="w-12 h-12 rounded-xl bg-emerald-100 border border-emerald-300 text-emerald-700 flex items-center justify-center mx-auto mb-3">
                  <ShieldCheck size={24} />
                </div>
                <h1 className="font-display text-[24px] sm:text-[28px] font-extrabold text-[#171412] leading-tight">
                  {t('পাসওয়ার্ড পরিবর্তন সফল!', 'Password Updated!')}
                </h1>
                <p className="text-[13px] text-[#171412]/75 mt-1.5 font-medium">
                  {t('আপনার নতুন পাসওয়ার্ড সফলভাবে সংরক্ষণ করা হয়েছে।', 'Your new password has been saved securely.')}
                </p>
              </>
            )}
          </div>

          {/* Segmented Mode Switch on Main Login View */}
          {authView === 'login' && (
            <div className="grid grid-cols-2 gap-1 p-1 mb-5 rounded-xl bg-[#e7e4d8] border border-[#171412]/15">
              <button
                type="button"
                onClick={() => {
                  setLoginTab('password');
                  resetMessages();
                }}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  loginTab === 'password'
                    ? 'bg-[#fbf9ef] text-[#171412] shadow-sm'
                    : 'text-[#171412]/65 hover:text-[#171412]'
                }`}
              >
                {t('পাসওয়ার্ড দিয়ে', 'Password Login')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginTab('otp');
                  resetMessages();
                }}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  loginTab === 'otp'
                    ? 'bg-[#fbf9ef] text-[#171412] shadow-sm'
                    : 'text-[#171412]/65 hover:text-[#171412]'
                }`}
              >
                {t('OTP কোড দিয়ে', 'Email / Phone OTP')}
              </button>
            </div>
          )}

          {/* Error & Status Alerts */}
          {errorMsg && (
            <div role="alert" className="mb-5 p-3.5 rounded-[14px] bg-rose-50 border border-rose-300 text-rose-800 text-[13px] font-bold text-center">
              {errorMsg}
            </div>
          )}

          {statusMsg && !errorMsg && (
            <div role="status" className="mb-5 p-3.5 rounded-[14px] bg-emerald-50 border border-emerald-300 text-emerald-800 text-[13px] font-bold text-center">
              {statusMsg}
            </div>
          )}

          {/* VIEW 1A: PASSWORD LOGIN */}
          {authView === 'login' && loginTab === 'password' && (
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <div>
                <label className="block text-[13px] font-bold text-[#171412] mb-1.5">
                  {t('ইমেইল ঠিকানা', 'Email Address')}
                </label>
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="name@gmail.com"
                  autoComplete="email"
                  className="w-full h-12 px-4 rounded-[14px] bg-[#fbf9ef] border border-[#171412]/25 text-[14px] font-semibold text-[#171412] placeholder-[#171412]/40 focus:outline-none focus:border-[#ff7722]"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[13px] font-bold text-[#171412]">
                    {t('পাসওয়ার্ড', 'Password')}
                  </label>
                  <button
                    type="button"
                    onClick={openForgotPassword}
                    className="text-[12px] font-extrabold text-[#813502] hover:text-[#ff7722] hover:underline cursor-pointer"
                  >
                    {t('পাসওয়ার্ড ভুলে গেছেন?', 'Forgot Password?')}
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showLoginPassword ? 'text' : 'password'}
                    value={passwordInput}
                    onChange={(e) => {
                      setPasswordInput(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    className="w-full h-12 pl-4 pr-11 rounded-[14px] bg-[#fbf9ef] border border-[#171412]/25 text-[14px] font-semibold text-[#171412] placeholder-[#171412]/40 focus:outline-none focus:border-[#ff7722]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                    aria-label={showLoginPassword ? t('পাসওয়ার্ড লুকান', 'Hide password') : t('পাসওয়ার্ড দেখুন', 'Show password')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#171412]/50 hover:text-[#171412] cursor-pointer"
                  >
                    {showLoginPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <Button type="submit" variant="orange" size="lg" className="w-full justify-center" disabled={loading}>
                {loading ? t('যাচাই করা হচ্ছে...', 'Signing in...') : t('লগইন করুন', 'Sign In')}
              </Button>

              <div className="text-center pt-3 border-t border-[#171412]/10">
                <span className="text-[13px] text-[#171412]/70 font-medium">
                  {t('একাউন্ট নেই?', 'No account yet?')}{' '}
                </span>
                <Link to="/register" className="text-[13px] font-extrabold text-[#813502] hover:underline">
                  {t('রেজিস্ট্রেশন করুন', 'Register Now')}
                </Link>
              </div>
            </form>
          )}

          {/* VIEW 1B: OTP QUICK LOGIN */}
          {authView === 'login' && loginTab === 'otp' && (
            otpStep === 'identifier' ? (
              <form onSubmit={handleSendQuickOtp} className="space-y-4">
                <div>
                  <label className="block text-[13px] font-bold text-[#171412] mb-1.5">
                    {t('ইমেইল অথবা ফোন নম্বর', 'Email or Phone Number')}
                  </label>
                  <input
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="name@gmail.com বা 017XXXXXXXX"
                    className="w-full h-12 px-4 rounded-[14px] bg-[#fbf9ef] border border-[#171412]/25 text-[14px] font-semibold text-[#171412] placeholder-[#171412]/40 focus:outline-none focus:border-[#ff7722]"
                    required
                  />
                </div>

                <Button type="submit" variant="orange" size="lg" className="w-full justify-center" disabled={loading}>
                  {loading ? t('কোড পাঠানো হচ্ছে...', 'Sending code...') : t('ভেরিফিকেশন কোড পাঠান', 'Send Login Code')}
                </Button>

                <div className="text-center pt-3 border-t border-[#171412]/10">
                  <span className="text-[13px] text-[#171412]/70 font-medium">
                    {t('একাউন্ট নেই?', 'No account yet?')}{' '}
                  </span>
                  <Link to="/register" className="text-[13px] font-extrabold text-[#813502] hover:underline">
                    {t('রেজিস্ট্রেশন করুন', 'Register Now')}
                  </Link>
                </div>
              </form>
            ) : (
              <form onSubmit={handleVerifyQuickOtp} className="space-y-5">
                <div>
                  <label className="block text-[13px] font-bold text-[#171412] mb-2 text-center">
                    {t('আপনার ইমেইলে প্রাপ্ত ৬-ডিজিট কোড লিখুন', 'Enter the 6-digit code received')}
                  </label>
                  <div className="flex justify-center gap-2 sm:gap-3" onPaste={handleOtpPaste}>
                    {otpValues.map((digit, idx) => (
                      <input
                        key={idx}
                        id={`login-otp-${idx}`}
                        type="text"
                        inputMode="numeric"
                        autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                        value={digit}
                        onChange={(e) => handleOtpChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        className="w-11 h-12 sm:w-12 sm:h-14 text-center font-display text-[20px] sm:text-[24px] font-black rounded-[12px] bg-[#fbf9ef] border border-[#171412]/30 focus:border-[#ff7722] focus:bg-[#ffffff] focus:outline-none"
                      />
                    ))}
                  </div>
                </div>

                <Button type="submit" variant="orange" size="lg" className="w-full justify-center" disabled={loading}>
                  {loading ? t('যাচাই করা হচ্ছে...', 'Verifying...') : t('লগইন নিশ্চিত করুন', 'Log In Now')}
                </Button>

                <div className="flex items-center justify-between text-[13px] pt-2 border-t border-[#171412]/10">
                  <button
                    type="button"
                    onClick={() => {
                      setOtpStep('identifier');
                      setOtpValues(['', '', '', '', '', '']);
                      resetMessages();
                    }}
                    className="font-bold text-[#171412]/70 hover:text-[#171412] cursor-pointer"
                  >
                    ← {t('নম্বর পরিবর্তন', 'Change')}
                  </button>

                  <button
                    type="button"
                    disabled={resendCountdown > 0 || loading}
                    onClick={handleSendQuickOtp}
                    className={`font-extrabold ${resendCountdown > 0 ? 'text-[#171412]/40 cursor-not-allowed' : 'text-[#813502] hover:underline cursor-pointer'}`}
                  >
                    {resendCountdown > 0
                      ? t(`পুনরায় কোড (${resendCountdown}সে)`, `Resend code (${resendCountdown}s)`)
                      : t('কোড পুনরায় পাঠান', 'Resend code')}
                  </button>
                </div>
              </form>
            )
          )}

          {/* VIEW 2: FORGOT PASSWORD — STEP 1 (ENTER GMAIL) */}
          {authView === 'forgot_email' && (
            <form onSubmit={handleSendForgotOtp} className="space-y-4">
              <div>
                <label className="block text-[13px] font-bold text-[#171412] mb-1.5">
                  {t('নিবন্ধিত জিমেইল / ইমেইল ঠিকানা', 'Registered Gmail / Email')}
                </label>
                <input
                  type="email"
                  value={forgotEmail}
                  onChange={(e) => {
                    setForgotEmail(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="yourname@gmail.com"
                  autoComplete="email"
                  className="w-full h-12 px-4 rounded-[14px] bg-[#fbf9ef] border border-[#171412]/25 text-[14px] font-semibold text-[#171412] placeholder-[#171412]/40 focus:outline-none focus:border-[#ff7722]"
                  required
                />
              </div>

              <Button type="submit" variant="orange" size="lg" className="w-full justify-center" disabled={loading}>
                {loading ? t('কোড পাঠানো হচ্ছে...', 'Sending code...') : t('জিমেইলে ভেরিফিকেশন কোড পাঠান', 'Send Gmail Verification Code')}
              </Button>

              <div className="text-center pt-3 border-t border-[#171412]/10">
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setAuthView('login');
                  }}
                  className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#813502] hover:underline cursor-pointer"
                >
                  <ArrowLeft size={14} />
                  <span>{t('লগইনে ফিরে যান', 'Back to Login')}</span>
                </button>
              </div>
            </form>
          )}

          {/* VIEW 3: FORGOT PASSWORD — STEP 2 (VERIFY 6-DIGIT GMAIL OTP) */}
          {authView === 'forgot_verify' && (
            <form onSubmit={handleVerifyForgotOtp} className="space-y-5">
              <OtpInput
                value={forgotOtpToken}
                onChange={(val) => {
                  setForgotOtpToken(val);
                  if (errorMsg) setErrorMsg('');
                }}
                disabled={loading}
              />

              <Button type="submit" variant="orange" size="lg" className="w-full justify-center" disabled={loading || forgotOtpToken.length !== 6}>
                {loading ? t('কোড যাচাই হচ্ছে...', 'Verifying code...') : t('কোড যাচাই করুন →', 'Verify Code →')}
              </Button>

              <div className="flex items-center justify-between text-[13px] pt-2 border-t border-[#171412]/10">
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setAuthView('forgot_email');
                  }}
                  className="font-bold text-[#171412]/70 hover:text-[#171412] cursor-pointer"
                >
                  ← {t('ইমেইল পরিবর্তন', 'Change Email')}
                </button>

                <button
                  type="button"
                  disabled={resendCountdown > 0 || loading}
                  onClick={handleSendForgotOtp}
                  className={`font-extrabold ${resendCountdown > 0 ? 'text-[#171412]/40 cursor-not-allowed' : 'text-[#813502] hover:underline cursor-pointer'}`}
                >
                  {resendCountdown > 0
                    ? t(`পুনরায় কোড (${resendCountdown}সে)`, `Resend (${resendCountdown}s)`)
                    : t('কোড পুনরায় পাঠান', 'Resend code')}
                </button>
              </div>
            </form>
          )}

          {/* VIEW 4: FORGOT PASSWORD — STEP 3 (SET NEW PASSWORD) */}
          {authView === 'forgot_reset' && (
            <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
              <div>
                <label className="block text-[13px] font-bold text-[#171412] mb-1.5">
                  {t('নতুন পাসওয়ার্ড * (কমপক্ষে ৬ অক্ষর)', 'New Password * (min 6 chars)')}
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder="নতুন পাসওয়ার্ড লিখুন"
                    minLength={6}
                    autoComplete="new-password"
                    className="w-full h-12 pl-4 pr-11 rounded-[14px] bg-[#fbf9ef] border border-[#171412]/25 text-[14px] font-semibold text-[#171412] placeholder-[#171412]/40 focus:outline-none focus:border-[#059669]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? t('পাসওয়ার্ড লুকান', 'Hide password') : t('পাসওয়ার্ড দেখুন', 'Show password')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#171412]/50 hover:text-[#171412] cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[13px] font-bold text-[#171412] mb-1.5">
                  {t('নতুন পাসওয়ার্ড নিশ্চিত করুন *', 'Confirm New Password *')}
                </label>
                <div className="relative">
                  <input
                    type={showConfirmNewPassword ? 'text' : 'password'}
                    value={confirmNewPassword}
                    onChange={(e) => {
                      setConfirmNewPassword(e.target.value);
                      if (errorMsg) setErrorMsg('');
                    }}
                    placeholder="পাসওয়ার্ড পুনরায় লিখুন"
                    minLength={6}
                    autoComplete="new-password"
                    className="w-full h-12 pl-4 pr-11 rounded-[14px] bg-[#fbf9ef] border border-[#171412]/25 text-[14px] font-semibold text-[#171412] placeholder-[#171412]/40 focus:outline-none focus:border-[#059669]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmNewPassword((prev) => !prev)}
                    aria-label={showConfirmNewPassword ? t('পাসওয়ার্ড লুকান', 'Hide password') : t('পাসওয়ার্ড দেখুন', 'Show password')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#171412]/50 hover:text-[#171412] cursor-pointer"
                  >
                    {showConfirmNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <Button type="submit" variant="orange" size="lg" className="w-full justify-center" disabled={loading}>
                {loading ? t('পাসওয়ার্ড আপডেট হচ্ছে...', 'Updating password...') : t('পাসওয়ার্ড সংরক্ষণ করুন', 'Save New Password')}
              </Button>
            </form>
          )}

          {/* VIEW 5: FORGOT PASSWORD SUCCESS */}
          {authView === 'forgot_success' && (
            <div className="space-y-3 pt-2">
              <Button
                type="button"
                variant="orange"
                size="lg"
                className="w-full justify-center"
                onClick={handleGoToDashboardAfterReset}
              >
                {t('সরাসরি ড্যাশবোর্ডে প্রবেশ করুন →', 'Go to Dashboard →')}
              </Button>
              <button
                type="button"
                onClick={handleReturnToPasswordLogin}
                className="w-full py-3 rounded-[14px] bg-[#fbf9ef] border border-[#171412]/20 text-[13px] font-bold text-[#171412] hover:bg-white transition-colors cursor-pointer"
              >
                {t('নতুন পাসওয়ার্ড দিয়ে লগইন করুন', 'Sign In with New Password')}
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
};
