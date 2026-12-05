import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Building2,
  Phone,
  Link as LinkIcon,
  CreditCard,
  ArrowRight,
  ShieldCheck,
  KeyRound,
  CheckCircle2,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { tripAPI } from '../api/tripAPI';
import { useUI } from '../context/UIContext';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';

const GATEWAYS = [
  {
    id: 'cashfree',
    name: 'Cashfree PG v3',
    desc: 'Instant Checkout, Easy Split & Mobile Vendor Settlement',
    idLabel: 'Cashfree App ID (Optional)',
    secretLabel: 'Cashfree Secret Key (Optional)',
  },
  {
    id: 'phonepe',
    name: 'PhonePe PG v2',
    desc: 'Standard Checkout v2 & UPI App Intent',
    idLabel: 'PhonePe Client ID (Optional)',
    secretLabel: 'PhonePe Client Secret (Optional)',
  },
  {
    id: 'upi',
    name: 'Mobile-Linked UPI',
    desc: 'Direct VPA Intent QR + UTR Verification',
    idLabel: null,
    secretLabel: null,
  },
];

const Onboarding = () => {
  const navigate = useNavigate();
  const { setUser } = useUI();
  const [loading, setLoading] = useState(false);
  const [showCredentials, setShowCredentials] = useState(false);
  const [formData, setFormData] = useState({
    organization: '',
    phone: '',
    website: '',
    upi_id: '',
    payment_gateway: 'cashfree',
    gateway_env: 'sandbox',
    gateway_merchant_id: '',
    gateway_secret_key: '',
  });

  // Extract 10-digit Indian mobile for instant UPI suggestions & verification badge
  const phoneDigits = useMemo(() => {
    const cleaned = formData.phone.replace(/\D/g, '');
    if (cleaned.length >= 10) {
      const last10 = cleaned.slice(-10);
      if (/^[6-9]\d{9}$/.test(last10)) return last10;
    }
    return '';
  }, [formData.phone]);

  const upiValid = /^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/.test(formData.upi_id.trim());
  const selectedGateway = GATEWAYS.find((g) => g.id === formData.payment_gateway) || GATEWAYS[0];

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.organization.trim()) {
      toast.error('Please enter your agency or organization name.');
      return;
    }
    if (!phoneDigits) {
      toast.error('Please enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (!upiValid) {
      toast.error('Please enter a valid mobile-linked UPI ID (e.g. 9876543210@ybl).');
      return;
    }

    setLoading(true);
    try {
      const res = await tripAPI.auth.onboarding(formData);
      if (res?.user) setUser(res.user);
      toast.success('Agency identity & payment gateway linked!');
      navigate('/dashboard', { replace: true });
    } catch (error) {
      const msg = error.response?.data?.detail || error.response?.data?.msg || error.message;
      toast.error(`Onboarding failed: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 md:p-10 selection:bg-[#D96C4A]/20">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        className="max-w-3xl w-full"
      >
        <div className="boarding-pass rounded-[2.5rem] p-8 sm:p-12">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-[#D96C4A] text-white flex items-center justify-center shadow-lg shadow-[#D96C4A]/25">
                <Building2 className="w-7 h-7" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
                  One-Time Agency Provisioning
                </span>
                <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#1C2B23]">
                  Agency &amp; Gateway Setup
                </h1>
              </div>
            </div>

            {phoneDigits && (
              <div className="sage-glass rounded-full px-4 py-2 inline-flex items-center gap-2 text-xs font-bold text-[#4A7C59] self-start">
                <CheckCircle2 className="w-4 h-4" /> +91 {phoneDigits} Validated
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Agency Identity + Mobile */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D] ml-1">
                  Agency / Brand Name *
                </label>
                <div className="relative">
                  <Building2 className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5A6B5D]" />
                  <input
                    required
                    type="text"
                    placeholder="Saffron Voyages Pvt Ltd"
                    className="neu-inset w-full h-13 py-3.5 pl-11 pr-4 rounded-2xl font-semibold text-sm text-[#1C2B23] outline-none"
                    value={formData.organization}
                    onChange={(e) => setFormData({ ...formData, organization: e.target.value })}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D] ml-1">
                  Settlement Mobile Number *
                </label>
                <div className="relative">
                  <Smartphone className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#D96C4A]" />
                  <input
                    required
                    type="tel"
                    placeholder="+91 98765 43210"
                    className="neu-inset w-full h-13 py-3.5 pl-11 pr-4 rounded-2xl font-mono font-bold text-sm text-[#1C2B23] outline-none"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  />
                </div>
                <p className="text-[11px] text-[#5A6B5D] ml-1">
                  Linked directly to your Cashfree/PhonePe merchant &amp; vendor settlement rail.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D] ml-1">
                  Official Website (Optional)
                </label>
                <div className="relative">
                  <LinkIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5A6B5D]" />
                  <input
                    type="url"
                    placeholder="https://saffronvoyages.in"
                    className="neu-inset w-full h-13 py-3.5 pl-11 pr-4 rounded-2xl font-semibold text-sm text-[#1C2B23] outline-none"
                    value={formData.website}
                    onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D] ml-1">
                  Mobile-Linked UPI Handle *
                </label>
                <div className="relative">
                  <CreditCard className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#7BA4A8]" />
                  <input
                    required
                    type="text"
                    placeholder={phoneDigits ? `${phoneDigits}@ybl` : '9876543210@ybl'}
                    className="neu-inset w-full h-13 py-3.5 pl-11 pr-4 rounded-2xl font-mono font-bold text-sm text-[#1C2B23] outline-none"
                    value={formData.upi_id}
                    onChange={(e) => setFormData({ ...formData, upi_id: e.target.value.toLowerCase() })}
                  />
                </div>
                {phoneDigits && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {[`${phoneDigits}@ybl`, `${phoneDigits}@paytm`, `${phoneDigits}@okicici`].map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => setFormData({ ...formData, upi_id: sug })}
                        className="px-2.5 py-1 rounded-full bg-[#EFECE4] hover:bg-[#D96C4A]/15 text-[10px] font-mono font-bold text-[#1C2B23] transition-colors"
                      >
                        {sug}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="boarding-divider my-6" />

            {/* Payment Gateway Provider Selection */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D] ml-1">
                  Select Payment Gateway Rail
                </label>
                {formData.payment_gateway !== 'upi' && (
                  <div className="inline-flex rounded-full neu-inset p-1 text-[10px] font-bold">
                    {['sandbox', 'production'].map((env) => (
                      <button
                        key={env}
                        type="button"
                        onClick={() => setFormData({ ...formData, gateway_env: env })}
                        className={`px-3 py-1 rounded-full uppercase transition-all ${
                          formData.gateway_env === env
                            ? 'bg-[#1C2B23] text-white'
                            : 'text-[#5A6B5D]'
                        }`}
                      >
                        {env}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {GATEWAYS.map((gw) => {
                  const active = formData.payment_gateway === gw.id;
                  return (
                    <button
                      key={gw.id}
                      type="button"
                      onClick={() => setFormData({ ...formData, payment_gateway: gw.id })}
                      className={`text-left p-4 rounded-2xl transition-all border-2 ${
                        active
                          ? 'neu-clay border-[#D96C4A] bg-white'
                          : 'bg-[#EFECE4]/70 border-transparent hover:bg-white/80'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-display font-bold text-sm text-[#1C2B23]">{gw.name}</span>
                        {active && <CheckCircle2 className="w-4 h-4 text-[#D96C4A]" />}
                      </div>
                      <p className="text-[11px] text-[#5A6B5D] leading-snug">{gw.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Direct Agency API Keys (Encrypted via Fernet) */}
            {selectedGateway.id !== 'upi' && (
              <div className="rounded-2xl sage-glass p-4 space-y-3">
                <button
                  type="button"
                  onClick={() => setShowCredentials((v) => !v)}
                  className="w-full flex items-center justify-between text-xs font-bold text-[#1C2B23]"
                >
                  <span className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#D96C4A]" />
                    Connect Own {selectedGateway.name} API Keys (Optional — Encrypted)
                  </span>
                  <span className="text-[#D96C4A]">{showCredentials ? 'Hide' : 'Configure'}</span>
                </button>

                <AnimatePresence>
                  {showCredentials && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden grid grid-cols-1 md:grid-cols-2 gap-4 pt-2"
                    >
                      <input
                        type="text"
                        placeholder={selectedGateway.idLabel}
                        className="neu-inset h-12 px-4 rounded-xl font-mono text-xs text-[#1C2B23] outline-none"
                        value={formData.gateway_merchant_id}
                        onChange={(e) => setFormData({ ...formData, gateway_merchant_id: e.target.value })}
                      />
                      <input
                        type="password"
                        placeholder={selectedGateway.secretLabel}
                        className="neu-inset h-12 px-4 rounded-xl font-mono text-xs text-[#1C2B23] outline-none"
                        value={formData.gateway_secret_key}
                        onChange={(e) => setFormData({ ...formData, gateway_secret_key: e.target.value })}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
                <p className="text-[11px] text-[#5A6B5D]">
                  Leave blank to use Y.A.S.H platform gateway routing linked to your verified mobile (+91 {phoneDigits || 'XXXXXXXXXX'}).
                </p>
              </div>
            )}

            <Button
              type="submit"
              disabled={loading}
              className="w-full h-14 bg-[#1C2B23] hover:bg-[#D96C4A] text-white rounded-full font-bold text-base shadow-xl transition-all group"
            >
              {loading ? 'Provisioning Agency & Gateway...' : 'Activate Agency Terminal'}
              {!loading && <ArrowRight className="ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform" />}
            </Button>
          </form>
        </div>
      </motion.div>
    </div>
  );
};

export default Onboarding;
