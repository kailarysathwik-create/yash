import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Shield,
  Building,
  Smartphone,
  Globe,
  CreditCard,
  Save,
  LoaderCircle,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';
import { tripAPI } from '../api/tripAPI';
import { useUI } from '../context/UIContext';
import { toast } from 'sonner';

const Profile = () => {
  const { setUser: setContextUser } = useUI();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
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

  useEffect(() => {
    const fetchUser = async () => {
      try {
        const data = await tripAPI.auth.getMe();
        setUser(data);
        setFormData({
          organization: data.organization || '',
          phone: data.phone || '',
          website: data.website || '',
          upi_id: data.upi_id || '',
          payment_gateway: data.payment_gateway || 'cashfree',
          gateway_env: data.gateway_env || 'sandbox',
          gateway_merchant_id: '',
          gateway_secret_key: '',
        });
      } catch {
        toast.error('Failed to sync agency profile');
      } finally {
        setLoading(false);
      }
    };
    fetchUser();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      const res = await tripAPI.auth.updateProfile(formData);
      if (res?.user) {
        setUser(res.user);
        setContextUser(res.user);
      }
      setFormData((f) => ({ ...f, gateway_merchant_id: '', gateway_secret_key: '' }));
      toast.success('Agency profile & gateway settings updated');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Update failed.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LoaderCircle className="w-10 h-10 text-[#D96C4A] animate-spin" />
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-4xl mx-auto px-6 py-12 md:py-16 pb-36 text-[#1C2B23]"
    >
      <header className="mb-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl neu-clay flex items-center justify-center text-[#D96C4A]">
            <Shield className="w-7 h-7" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
              Agency Configuration
            </span>
            <h1 className="font-display text-4xl font-bold text-[#1C2B23]">Agency Settings</h1>
          </div>
        </div>

        {user?.gateway_ready && (
          <div className="sage-glass rounded-full px-4 py-2 inline-flex items-center gap-2 text-xs font-bold text-[#4A7C59] self-start">
            <CheckCircle2 className="w-4 h-4" /> Gateway Ready ({user.payment_gateway?.toUpperCase()})
          </div>
        )}
      </header>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Identity */}
        <section className="boarding-pass rounded-3xl p-8 space-y-5">
          <div className="flex items-center gap-2.5 text-[#D96C4A]">
            <Building className="w-4 h-4" />
            <h2 className="text-xs font-bold uppercase tracking-widest">Organization Identity</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] ml-1">
                Account Email (Locked)
              </label>
              <div className="neu-inset rounded-xl h-12 px-4 mt-1 flex items-center font-mono text-xs text-[#5A6B5D]">
                {user?.email}
              </div>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] ml-1">
                Organization Name
              </label>
              <input
                type="text"
                className="neu-inset w-full rounded-xl h-12 px-4 mt-1 font-semibold text-sm outline-none"
                value={formData.organization}
                onChange={(e) => setFormData({ ...formData, organization: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] ml-1">
                Linked Settlement Mobile
              </label>
              <div className="relative mt-1">
                <Smartphone className="w-4 h-4 text-[#D96C4A] absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  className="neu-inset w-full rounded-xl h-12 pl-11 pr-4 font-mono font-bold text-sm outline-none"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                />
              </div>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] ml-1">
                Website
              </label>
              <div className="relative mt-1">
                <Globe className="w-4 h-4 text-[#7BA4A8] absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  className="neu-inset w-full rounded-xl h-12 pl-11 pr-4 font-semibold text-sm outline-none"
                  value={formData.website}
                  onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Payment Gateway */}
        <section className="boarding-pass rounded-3xl p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-[#D96C4A]">
              <CreditCard className="w-4 h-4" />
              <h2 className="text-xs font-bold uppercase tracking-widest">Payment Gateway &amp; Settlement</h2>
            </div>

            <div className="inline-flex rounded-full neu-inset p-1 text-[10px] font-bold">
              {['sandbox', 'production'].map((env) => (
                <button
                  key={env}
                  type="button"
                  onClick={() => setFormData({ ...formData, gateway_env: env })}
                  className={`px-3 py-1 rounded-full uppercase transition-all ${
                    formData.gateway_env === env ? 'bg-[#1C2B23] text-white' : 'text-[#5A6B5D]'
                  }`}
                >
                  {env}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            {[
              { id: 'cashfree', label: 'Cashfree PG' },
              { id: 'phonepe', label: 'PhonePe PG' },
              { id: 'upi', label: 'Mobile UPI' },
            ].map((gw) => (
              <button
                key={gw.id}
                type="button"
                onClick={() => setFormData({ ...formData, payment_gateway: gw.id })}
                className={`py-3 px-4 rounded-2xl text-xs font-bold border-2 transition-all ${
                  formData.payment_gateway === gw.id
                    ? 'neu-clay border-[#D96C4A] text-[#1C2B23]'
                    : 'bg-[#EFECE4]/70 border-transparent text-[#5A6B5D]'
                }`}
              >
                {gw.label}
              </button>
            ))}
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] ml-1">
              Mobile-Linked UPI VPA
            </label>
            <input
              type="text"
              className="neu-inset w-full rounded-xl h-12 px-4 mt-1 font-mono font-bold text-sm outline-none"
              value={formData.upi_id}
              onChange={(e) => setFormData({ ...formData, upi_id: e.target.value.toLowerCase() })}
              placeholder="9876543210@ybl"
            />
          </div>

          {formData.payment_gateway !== 'upi' && (
            <div className="sage-glass rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between text-xs font-bold text-[#1C2B23]">
                <span className="inline-flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#D96C4A]" />
                  Rotate / Set {formData.payment_gateway.toUpperCase()} Credentials
                </span>
                {user?.gateway_merchant_id_masked && (
                  <span className="font-mono text-[11px] text-[#5A6B5D]">
                    Saved: {user.gateway_merchant_id_masked}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder={formData.payment_gateway === 'cashfree' ? 'New Cashfree App ID' : 'New PhonePe Client ID'}
                  value={formData.gateway_merchant_id}
                  onChange={(e) => setFormData({ ...formData, gateway_merchant_id: e.target.value })}
                  className="neu-inset h-11 px-4 rounded-xl font-mono text-xs outline-none"
                />
                <input
                  type="password"
                  placeholder={formData.payment_gateway === 'cashfree' ? 'New Cashfree Secret Key' : 'New PhonePe Client Secret'}
                  value={formData.gateway_secret_key}
                  onChange={(e) => setFormData({ ...formData, gateway_secret_key: e.target.value })}
                  className="neu-inset h-11 px-4 rounded-xl font-mono text-xs outline-none"
                />
              </div>
            </div>
          )}
        </section>

        <button
          type="submit"
          disabled={saving}
          className="h-14 px-10 rounded-full bg-[#1C2B23] hover:bg-[#D96C4A] text-white font-bold text-sm inline-flex items-center gap-2.5 shadow-xl transition-all"
        >
          {saving ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>{saving ? 'Synchronizing...' : 'Save Agency Settings'}</span>
        </button>
      </form>
    </motion.div>
  );
};

export default Profile;
