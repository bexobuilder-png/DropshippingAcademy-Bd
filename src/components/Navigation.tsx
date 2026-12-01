import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { getCurrentUserSession, subscribeToAuthSession, clearUserSession, UserSession } from '../services/auth';
import { DropshippingAcademyBdLogo } from './svg/BrandLogo';
import { Home, BookOpen, Award, User, Bell, Menu, X, LogOut, ArrowRight, LayoutDashboard } from 'lucide-react';

export interface NavigationProps {
  onOpenMenu?: () => void;
}

export const Navigation: React.FC<NavigationProps> = ({ onOpenMenu }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [session, setSession] = useState<UserSession | null>(() => getCurrentUserSession());
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  useEffect(() => {
    return subscribeToAuthSession((s) => setSession(s));
  }, []);

  // Close mobile drawer on route change
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location.pathname]);

  const isActive = (path: string) => location.pathname === path;

  const isDashboardRoute = [
    '/dashboard',
    '/my-courses',
    '/certificates',
    '/profile',
  ].some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`));

  const dashboardNavItems = [
    { path: '/dashboard', label: t('হোম', 'Home'), icon: Home },
    { path: '/my-courses', label: t('মাই কোর্স', 'My Courses'), icon: BookOpen },
    { path: '/certificates', label: t('সার্টিফিকেট', 'Certificate'), icon: Award },
    { path: '/profile', label: t('প্রোফাইল', 'Profile'), icon: User },
  ];

  const handleLogout = async () => {
    await clearUserSession();
    setIsMobileMenuOpen(false);
    navigate('/');
  };

  // =========================================================================
  // DASHBOARD LAYOUT (STUDENT PORTAL)
  // =========================================================================
  if (isDashboardRoute) {
    return (
      <>
        {/* Dashboard Top Header */}
        <header className="sticky top-0 z-40 w-full bg-white border-b border-gray-100 px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link to="/dashboard" className="flex items-center gap-2">
              <DropshippingAcademyBdLogo className="h-8" />
            </Link>
            <span className="hidden sm:inline-block px-2.5 py-0.5 bg-emerald-50 text-emerald-700 text-[11px] font-black rounded-full border border-emerald-200 uppercase tracking-wider">
              {t('স্টুডেন্ট পোর্টাল', 'Student Portal')}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="text-xs font-bold text-gray-500 hover:text-emerald-700 hidden sm:inline-block px-3 py-1.5 rounded-lg hover:bg-gray-50 transition-colors"
            >
              {t('মূল সাইট', 'Main Site')}
            </Link>

            <button
              type="button"
              className="p-2 text-gray-500 hover:bg-gray-100 rounded-full relative transition-colors"
              title={t('বিজ্ঞপ্তি', 'Notifications')}
            >
              <Bell size={18} />
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full border border-white"></span>
            </button>

            <div className="flex items-center gap-2 pl-2 border-l border-gray-100">
              <Link
                to="/profile"
                className="flex items-center gap-2 hover:opacity-80 transition-opacity"
              >
                <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-800 font-black text-xs flex items-center justify-center border border-emerald-200 overflow-hidden">
                  {session?.profilePic ? (
                    <img src={session.profilePic} alt="Profile" className="w-full h-full object-cover" />
                  ) : (
                    session?.firstName?.charAt(0) || 'U'
                  )}
                </div>
                <span className="hidden md:inline text-xs font-bold text-gray-700 max-w-[120px] truncate">
                  {session?.firstName || t('শিক্ষার্থী', 'Student')}
                </span>
              </Link>
            </div>
          </div>
        </header>

        {/* Dashboard Mobile Bottom Navigation */}
        <nav className="fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-gray-100 pb-[env(safe-area-inset-bottom)] sm:hidden shadow-lg">
          <div className="flex items-center justify-around h-16">
            {dashboardNavItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.path);
              return (
                <button
                  key={item.path}
                  onClick={() => navigate(item.path)}
                  className={`flex flex-col items-center justify-center gap-1 w-full h-full transition-colors ${
                    active ? 'text-[#059669]' : 'text-gray-400 hover:text-gray-600'
                  }`}
                >
                  <Icon size={20} fill={active ? 'currentColor' : 'none'} strokeWidth={active ? 2.5 : 2} />
                  <span className={`text-[10px] ${active ? 'font-black' : 'font-medium'}`}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Dashboard Desktop Sidebar */}
        <nav className="hidden sm:flex fixed left-0 top-16 bottom-0 w-64 bg-white border-r border-gray-100 flex-col justify-between py-6 px-4 z-30">
          <div className="space-y-1.5">
            <div className="px-3 pb-3 mb-2 border-b border-gray-100">
              <p className="text-[11px] font-black uppercase tracking-wider text-gray-400">
                {t('নেভিগেশন', 'Navigation')}
              </p>
            </div>
            {dashboardNavItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.path);
              return (
                <button
                  key={item.path}
                  onClick={() => navigate(item.path)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all cursor-pointer ${
                    active
                      ? 'bg-[#059669]/10 text-[#059669] font-bold shadow-sm'
                      : 'text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  <Icon size={20} strokeWidth={active ? 2.5 : 2} />
                  <span className="text-sm">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-4 border-t border-gray-100 space-y-1">
            <Link
              to="/"
              className="flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-bold text-gray-500 hover:bg-gray-50 transition-colors"
            >
              <ArrowRight size={16} />
              <span>{t('মূল সাইটে যান', 'Go to Main Website')}</span>
            </Link>
            <button
              onClick={handleLogout}
              className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
            >
              <LogOut size={16} />
              <span>{t('লগআউট', 'Log Out')}</span>
            </button>
          </div>
        </nav>
      </>
    );
  }

  // =========================================================================
  // PUBLIC WEBSITE LAYOUT (Landing, Register, Contact, Terms, etc.)
  // NO DESKTOP SIDEBAR OVERLAY, NO MOBILE BOTTOM TAB BAR
  // =========================================================================
  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-md border-b border-gray-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          {/* Brand Logo */}
          <Link to="/" className="flex items-center gap-2">
            <DropshippingAcademyBdLogo className="h-8 sm:h-9" />
          </Link>

          {/* Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-8">
            <Link
              to="/"
              className={`text-sm font-bold transition-colors ${
                isActive('/') ? 'text-[#059669]' : 'text-gray-700 hover:text-[#059669]'
              }`}
            >
              {t('হোম', 'Home')}
            </Link>
            <Link
              to="/registration"
              className={`text-sm font-bold transition-colors ${
                isActive('/registration') || isActive('/register')
                  ? 'text-[#059669]'
                  : 'text-gray-700 hover:text-[#059669]'
              }`}
            >
              {t('কোর্সসমূহ', 'Courses')}
            </Link>
            <Link
              to="/contact"
              className={`text-sm font-bold transition-colors ${
                isActive('/contact') ? 'text-[#059669]' : 'text-gray-700 hover:text-[#059669]'
              }`}
            >
              {t('যোগাযোগ', 'Contact')}
            </Link>
          </nav>

          {/* Desktop Right Actions */}
          <div className="hidden md:flex items-center gap-3">
            {session ? (
              <div className="flex items-center gap-2">
                <Link
                  to="/dashboard"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 text-[#059669] hover:bg-emerald-100 font-bold text-xs border border-emerald-200 transition-all shadow-sm"
                >
                  <LayoutDashboard size={16} />
                  <span>{t('ড্যাশবোর্ড', 'Dashboard')}</span>
                </Link>
                <button
                  onClick={handleLogout}
                  className="p-2 text-gray-400 hover:text-red-600 rounded-xl hover:bg-red-50 transition-colors"
                  title={t('লগআউট', 'Log Out')}
                >
                  <LogOut size={16} />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <Link
                  to="/login"
                  className="px-4 py-2 text-xs font-bold text-gray-700 hover:text-[#059669] transition-colors"
                >
                  {t('লগইন', 'Log In')}
                </Link>
                <Link
                  to="/registration"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold rounded-xl transition-all shadow-sm hover:shadow"
                >
                  <span>{t('ভর্তি হন', 'Enroll Now')}</span>
                  <ArrowRight size={14} />
                </Link>
              </div>
            )}
          </div>

          {/* Mobile Hamburger Toggle Button */}
          <div className="flex md:hidden items-center gap-2">
            {session && (
              <Link
                to="/dashboard"
                className="p-1.5 rounded-lg bg-emerald-50 text-[#059669] text-xs font-bold flex items-center gap-1 border border-emerald-200"
              >
                <LayoutDashboard size={14} />
                <span>{t('ড্যাশবোর্ড', 'Dashboard')}</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              className="p-2 text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
              aria-label={isMobileMenuOpen ? 'Close Menu' : 'Open Menu'}
            >
              {isMobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Drawer */}
        {isMobileMenuOpen && (
          <div className="md:hidden bg-white border-b border-gray-200 px-4 py-4 space-y-3 shadow-xl">
            <Link
              to="/"
              onClick={() => setIsMobileMenuOpen(false)}
              className={`block px-3 py-2 rounded-xl text-sm font-bold ${
                isActive('/') ? 'bg-emerald-50 text-[#059669]' : 'text-gray-700 hover:bg-gray-50'
              }`}
            >
              {t('হোম', 'Home')}
            </Link>
            <Link
              to="/registration"
              onClick={() => setIsMobileMenuOpen(false)}
              className={`block px-3 py-2 rounded-xl text-sm font-bold ${
                isActive('/registration') || isActive('/register')
                  ? 'bg-emerald-50 text-[#059669]'
                  : 'text-gray-700 hover:bg-gray-50'
              }`}
            >
              {t('কোর্সসমূহ', 'Courses')}
            </Link>
            <Link
              to="/contact"
              onClick={() => setIsMobileMenuOpen(false)}
              className={`block px-3 py-2 rounded-xl text-sm font-bold ${
                isActive('/contact') ? 'bg-emerald-50 text-[#059669]' : 'text-gray-700 hover:bg-gray-50'
              }`}
            >
              {t('যোগাযোগ', 'Contact')}
            </Link>

            <div className="pt-3 border-t border-gray-100 flex flex-col gap-2">
              {session ? (
                <>
                  <Link
                    to="/dashboard"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-[#059669] text-white text-xs font-bold shadow-sm"
                  >
                    <LayoutDashboard size={16} />
                    <span>{t('স্টুডেন্ট ড্যাশবোর্ড', 'Student Dashboard')}</span>
                  </Link>
                  <button
                    onClick={handleLogout}
                    className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-red-50 text-red-600 text-xs font-bold"
                  >
                    <LogOut size={16} />
                    <span>{t('লগআউট', 'Log Out')}</span>
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/registration"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-[#059669] text-white text-xs font-bold shadow-sm"
                  >
                    <span>{t('ভর্তি হন', 'Enroll Now')}</span>
                    <ArrowRight size={14} />
                  </Link>
                  <Link
                    to="/login"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-gray-50 text-gray-700 text-xs font-bold border border-gray-200"
                  >
                    <span>{t('লগইন করুন', 'Log In')}</span>
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>
    </>
  );
};
