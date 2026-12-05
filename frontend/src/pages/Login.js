import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  Compass,
  Navigation,
  ShieldCheck,
  CloudSun,
  CreditCard,
  ArrowRight,
  Mail,
  AlertCircle,
} from 'lucide-react';
import { tripAPI } from '../api/tripAPI';
import { supabase } from '../lib/supabaseClient';

const Login = () => {
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [magicSent, setMagicSent] = useState(false);
  const [authError, setAuthError] = useState(location.state?.error || '');

  useEffect(() => {
    if (location.state?.error) {
      setAuthError(location.state.error);
    }
  }, [location.state]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    setLoading(true);
    try {
      await tripAPI.auth.login(email);
      setMagicSent(true);
      toast.success('Access link sent! Check your email inbox.');
    } catch (error) {
      const msg = error.response?.data?.detail || 'Failed to send magic login link.';
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthError('');
    setOauthLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (error) {
        setAuthError(error.message);
        toast.error(`Google login failed: ${error.message}`);
        setOauthLoading(false);
      }
    } catch (error) {
      setAuthError('Identity provider handshake failed.');
      toast.error('Identity provider handshake failed');
      setOauthLoading(false);
    }
  };

  const pillars = [
    {
      icon: Compass,
      title: 'Real-Time AI Itineraries',
      desc: 'Groq-powered day plans grounded in live weather & OpenStreetMap landmarks.',
    },
    {
      icon: Navigation,
      title: 'Live Transit & OSRM Telemetry',
      desc: 'Flights, IRCTC trains, live PNR checks, and real driving distance calculations.',
    },
    {
      icon: CreditCard,
      title: 'Cashfree & PhonePe Gateway',
      desc: 'Mobile-linked onboarding with server-verified settlements & instant manifests.',
    },
  ];

  return (
    <div className="min-h-screen flex items-center justify-center p-6 md:p-10 selection:bg-[#D96C4A]/20">
      <div className="max-w-6xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left Editorial Brand Canvas */}
        <motion.div
          initial={{ opacity: 0, x: -24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-6 space-y-8"
        >
          <div className="inline-flex items-center gap-3 px-4 py-2 rounded-full sage-glass">
            <span className="w-2 h-2 rounded-full bg-[#4A7C59] animate-pulse" />
            <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#1C2B23]">
              Yatra And Stay Hub • Agency OS
            </span>
          </div>

          <div className="flex items-center gap-5">
            <div className="w-20 h-20 rounded-3xl neu-clay p-1.5 shrink-0">
              <img src="/logo.png" alt="Y.A.S.H Logo" className="w-full h-full object-cover rounded-2xl" />
            </div>
            <div>
              <h1 className="font-display text-5xl sm:text-6xl font-bold tracking-tight text-[#1C2B23] leading-none">
                Y.A.S.H
              </h1>
              <p className="text-sm font-medium text-[#5A6B5D] mt-2">
                Curated itineraries, live logistics &amp; verified agency settlements.
              </p>
            </div>
          </div>

          <div className="space-y-4 pt-2">
            {pillars.map((item, idx) => {
              const Icon = item.icon;
              return (
                <motion.div
                  key={item.title}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.15 + idx * 0.1 }}
                  className="neu-clay rounded-2xl p-4 flex items-start gap-4"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#D96C4A]/12 text-[#D96C4A] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-sm text-[#1C2B23]">{item.title}</h3>
                    <p className="text-xs text-[#5A6B5D] mt-0.5 leading-relaxed">{item.desc}</p>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </motion.div>

        {/* Right Tactile Login Card */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-6"
        >
          <div className="boarding-pass rounded-[2.5rem] p-8 sm:p-12">
            <div className="flex items-center justify-between mb-8">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
                  Agency Terminal
                </span>
                <h2 className="font-display text-3xl font-bold text-[#1C2B23] mt-1">Sign in to Hub</h2>
              </div>
              <div className="w-12 h-12 rounded-2xl neu-inset flex items-center justify-center text-[#D96C4A]">
                <ShieldCheck className="w-6 h-6" />
              </div>
            </div>

            {authError && (
              <div className="mb-6 rounded-2xl bg-[#C94A4A]/10 border border-[#C94A4A]/25 p-4 flex items-start gap-3 text-xs text-[#C94A4A] font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            {magicSent ? (
              <div className="rounded-3xl bg-[#4A7C59]/10 border border-[#4A7C59]/25 p-6 text-center space-y-3 mb-6">
                <Mail className="w-10 h-10 text-[#4A7C59] mx-auto" />
                <h3 className="font-display font-bold text-lg text-[#1C2B23]">Check your inbox</h3>
                <p className="text-xs text-[#5A6B5D] leading-relaxed">
                  We dispatched a one-time access link to <span className="font-bold text-[#1C2B23]">{email}</span>. Click it to authenticate.
                </p>
                <button
                  type="button"
                  onClick={() => setMagicSent(false)}
                  className="text-xs font-bold text-[#D96C4A] hover:underline"
                >
                  Use another email
                </button>
              </div>
            ) : (
              <form onSubmit={handleLogin} className="space-y-5">
                <div className="space-y-2">
                  <Label className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#5A6B5D] ml-1">
                    Agency Email
                  </Label>
                  <Input
                    type="email"
                    placeholder="founder@youragency.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="neu-inset h-14 px-5 font-semibold rounded-2xl border-none focus-visible:ring-0"
                    required
                  />
                </div>

                <Button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-[#D96C4A] hover:bg-[#C55B39] text-white rounded-full h-14 font-bold text-base shadow-lg shadow-[#D96C4A]/25 transition-all group"
                >
                  {loading ? 'Dispatching Link...' : 'Send Magic Access Link'}
                  {!loading && <ArrowRight className="w-4 h-4 ml-2 group-hover:translate-x-1 transition-transform" />}
                </Button>
              </form>
            )}

            <div className="boarding-divider my-8" />

            <div className="space-y-4">
              <Button
                type="button"
                onClick={handleGoogleLogin}
                disabled={oauthLoading}
                variant="outline"
                className="w-full h-14 rounded-full neu-clay border-white/80 text-[#1C2B23] hover:text-[#D96C4A] font-bold text-sm flex items-center justify-center gap-3"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                <span>{oauthLoading ? 'Redirecting to Google...' : 'Continue with Google'}</span>
              </Button>

              <div className="flex items-center justify-between pt-2 text-[11px] font-medium text-[#5A6B5D]">
                <span className="inline-flex items-center gap-1.5">
                  <CloudSun className="w-3.5 h-3.5 text-[#7BA4A8]" /> Open-Meteo &amp; OSRM Live
                </span>
                <span>© 2026 Y.A.S.H Studio</span>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

export default Login;
