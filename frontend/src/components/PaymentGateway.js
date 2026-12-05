import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { Button } from './ui/button';
import {
  ShieldCheck,
  Wallet,
  CheckCircle2,
  LoaderCircle,
  ArrowRight,
  CreditCard,
  Copy,
  Smartphone,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import { tripAPI } from '../api/tripAPI';
import QRCode from 'qrcode';
import { useNavigate } from 'react-router-dom';

/**
 * Real-Time Payment Gateway Checkout Component
 * Supports:
 *  - Cashfree PG v3 (window.Cashfree Checkout + Server-side Order Verification)
 *  - PhonePe Standard Checkout v2 (Server Order + Redirect + Server Verification)
 *  - Mobile-Linked UPI Intent QR + Real UTR Verification
 */
const PaymentGateway = ({
  tripId,
  amount,
  agencyCharge,
  customerPhone,
  customerEmail,
  customerName,
  onComplete,
}) => {
  const navigate = useNavigate();
  const [gatewayInfo, setGatewayInfo] = useState(null);
  const [selectedProvider, setSelectedProvider] = useState('cashfree');
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [orderState, setOrderState] = useState(null); // { order_id, provider, env, upi_uri, ... }
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [utrReference, setUtrReference] = useState('');
  const [statusError, setStatusError] = useState('');

  const loadGatewayInfo = useCallback(async () => {
    setLoadingInfo(true);
    try {
      const info = await tripAPI.getPaymentInfo(tripId);
      setGatewayInfo(info);
      setSelectedProvider(info.payment_gateway || 'cashfree');
    } catch (err) {
      toast.error('Failed to sync payment gateway settings');
    } finally {
      setLoadingInfo(false);
    }
  }, [tripId]);

  useEffect(() => {
    loadGatewayInfo();
  }, [loadGatewayInfo]);

  // Handle redirect callback (?order_id=...&provider=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const returnedOrderId = params.get('order_id');
    const returnedProvider = params.get('provider');
    if (!returnedOrderId) return;

    const verifyReturned = async () => {
      setProcessing(true);
      try {
        const res = await tripAPI.verifyPaymentOrder({
          trip_id: tripId,
          order_id: returnedOrderId,
          provider: returnedProvider || undefined,
        });
        if (res.verified) {
          toast.success(`Payment Verified (${res.transaction_id})`);
          window.history.replaceState(null, '', window.location.pathname);
          onComplete(res);
        }
      } catch (err) {
        setStatusError(err.response?.data?.detail || 'Returned payment not verified as paid.');
      } finally {
        setProcessing(false);
      }
    };
    verifyReturned();
  }, [tripId, onComplete]);

  const initiateCheckout = async () => {
    setStatusError('');
    setProcessing(true);
    try {
      const order = await tripAPI.createPaymentOrder({
        trip_id: tripId,
        provider: selectedProvider,
        agency_charge: agencyCharge,
        customer_phone: customerPhone || gatewayInfo?.agency_phone,
        customer_email: customerEmail,
        customer_name: customerName,
        return_url: `${window.location.origin}/trip/${tripId}?order_id={order_id}&provider=${selectedProvider}`,
      });

      setOrderState(order);

      if (order.provider === 'cashfree') {
        if (!window.Cashfree) {
          throw new Error('Cashfree JS SDK did not load. Check network connectivity.');
        }
        const cashfree = window.Cashfree({ mode: order.env === 'production' ? 'production' : 'sandbox' });
        const result = await cashfree.checkout({
          paymentSessionId: order.payment_session_id,
          redirectTarget: '_modal',
        });

        if (result?.error) {
          setStatusError(result.error.message || 'Checkout cancelled or failed.');
          setProcessing(false);
          return;
        }

        // Verify payment server-side immediately after modal resolves
        const verifyRes = await tripAPI.verifyPaymentOrder({
          trip_id: tripId,
          order_id: order.order_id,
          provider: 'cashfree',
        });
        if (verifyRes.verified) {
          toast.success(`Cashfree Settlement Verified: ${verifyRes.transaction_id}`);
          onComplete(verifyRes);
        } else {
          setStatusError(verifyRes.detail || 'Payment not confirmed yet. Click "Re-Verify Order Status".');
        }
      } else if (order.provider === 'phonepe') {
        if (order.redirect_url) {
          toast.info('Opening PhonePe Standard Checkout...');
          window.location.href = order.redirect_url;
        } else {
          throw new Error('PhonePe redirectUrl missing from order response.');
        }
      } else if (order.provider === 'upi' && order.upi_uri) {
        const qr = await QRCode.toDataURL(order.upi_uri, {
          width: 340,
          margin: 2,
          color: { dark: '#1C2B23', light: '#FFFFFF' },
        });
        setQrDataUrl(qr);
        toast.success('Mobile-linked UPI Intent QR generated');
      }
    } catch (err) {
      const msg = err.response?.data?.detail || err.message || 'Order creation failed';
      setStatusError(msg);
      toast.error(msg);
    } finally {
      setProcessing(false);
    }
  };

  const handleManualVerify = async () => {
    if (!orderState?.order_id) return;
    setStatusError('');
    setProcessing(true);
    try {
      const res = await tripAPI.verifyPaymentOrder({
        trip_id: tripId,
        order_id: orderState.order_id,
        provider: orderState.provider,
        utr_reference: orderState.provider === 'upi' ? utrReference : undefined,
      });
      if (res.verified) {
        toast.success(`Settlement Verified: ${res.transaction_id}`);
        onComplete(res);
      }
    } catch (err) {
      const msg = err.response?.data?.detail || 'Verification failed';
      setStatusError(msg);
      toast.error(msg);
    } finally {
      setProcessing(false);
    }
  };

  if (loadingInfo) {
    return (
      <div className="py-16 flex justify-center">
        <LoaderCircle className="w-8 h-8 text-[#D96C4A] animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="boarding-pass rounded-[2.5rem] p-8 sm:p-10 space-y-6"
      >
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#D96C4A]/15 text-[#D96C4A] flex items-center justify-center">
              <Wallet className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#7BA4A8]">
                Server-Verified Settlement
              </span>
              <h3 className="font-display text-2xl font-bold text-[#1C2B23]">Payment Gateway</h3>
            </div>
          </div>

          <div className="sage-glass rounded-full px-4 py-1.5 inline-flex items-center gap-2 text-xs font-bold text-[#1C2B23] self-start">
            <Smartphone className="w-3.5 h-3.5 text-[#4A7C59]" />
            <span>{customerPhone || gatewayInfo?.agency_phone || 'No mobile'}</span>
          </div>
        </div>

        {/* Gateway Selector */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { id: 'cashfree', label: 'Cashfree PG' },
            { id: 'phonepe', label: 'PhonePe PG' },
            { id: 'upi', label: 'UPI Intent' },
          ].map((gw) => (
            <button
              key={gw.id}
              type="button"
              onClick={() => {
                setSelectedProvider(gw.id);
                setOrderState(null);
                setQrDataUrl('');
                setStatusError('');
              }}
              className={`py-3 px-3 rounded-2xl text-xs font-bold border-2 transition-all ${
                selectedProvider === gw.id
                  ? 'neu-clay border-[#D96C4A] text-[#1C2B23]'
                  : 'bg-[#EFECE4]/70 border-transparent text-[#5A6B5D]'
              }`}
            >
              {gw.label}
            </button>
          ))}
        </div>

        {/* Amount Display */}
        <div className="neu-inset rounded-3xl p-6 text-center space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#5A6B5D]">
            Payable Settlement Amount
          </p>
          <p className="font-display text-4xl sm:text-5xl font-bold text-[#1C2B23]">
            ₹{Math.round(amount).toLocaleString()}
          </p>
          <p className="font-mono text-[11px] text-[#7BA4A8]">
            Payee: {gatewayInfo?.agency_name || 'Agency'} • {gatewayInfo?.upi_id || 'VPA Unset'}
          </p>
        </div>

        {statusError && (
          <div className="rounded-2xl bg-[#C94A4A]/10 border border-[#C94A4A]/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#C94A4A]">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="font-semibold">{statusError}</span>
            </div>
            {statusError.toLowerCase().includes('credentials') && (
              <button
                type="button"
                onClick={() => navigate('/profile')}
                className="underline font-bold shrink-0 text-left"
              >
                Configure in Agency Settings
              </button>
            )}
          </div>
        )}

        {/* UPI Intent QR Flow */}
        {orderState?.provider === 'upi' && qrDataUrl && (
          <div className="space-y-5 text-center">
            <div className="w-56 h-56 mx-auto bg-white rounded-3xl p-3 shadow-lg border border-[#E8E6E1]">
              <img src={qrDataUrl} alt="UPI Intent QR" className="w-full h-full object-contain" />
            </div>

            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(orderState.upi_id || '');
                  toast.success('UPI ID copied');
                }}
                className="px-4 py-2 rounded-full sage-glass text-xs font-mono font-bold text-[#1C2B23] inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" /> {orderState.upi_id}
              </button>
              <a
                href={orderState.upi_uri}
                className="px-4 py-2 rounded-full bg-[#D96C4A]/12 text-[#D96C4A] text-xs font-bold inline-flex items-center gap-1.5"
              >
                Open UPI App <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="text-left space-y-2">
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] ml-1">
                Bank UTR / UPI Reference Number *
              </label>
              <input
                type="text"
                placeholder="Enter 12-digit UTR after completing UPI transfer"
                value={utrReference}
                onChange={(e) => setUtrReference(e.target.value)}
                className="neu-inset w-full h-12 px-4 rounded-xl font-mono text-sm font-bold text-[#1C2B23] outline-none"
              />
            </div>

            <Button
              type="button"
              onClick={handleManualVerify}
              disabled={processing || utrReference.trim().length < 8}
              className="w-full h-14 rounded-full bg-[#4A7C59] hover:bg-[#3d694a] text-white font-bold text-base"
            >
              {processing ? 'Verifying UTR...' : 'Confirm & Verify UPI Settlement'}
              {!processing && <CheckCircle2 className="w-4 h-4 ml-2" />}
            </Button>
          </div>
        )}

        {/* Primary Action Button */}
        {(!orderState || orderState.provider !== 'upi') && (
          <div className="space-y-3">
            <Button
              type="button"
              onClick={initiateCheckout}
              disabled={processing}
              className="w-full h-14 rounded-full bg-[#D96C4A] hover:bg-[#C55B39] text-white font-bold text-base shadow-lg shadow-[#D96C4A]/25"
            >
              {processing ? (
                <span className="inline-flex items-center gap-2">
                  <LoaderCircle className="w-4 h-4 animate-spin" /> Communicating with {selectedProvider.toUpperCase()}...
                </span>
              ) : (
                <span className="inline-flex items-center gap-2">
                  Pay ₹{Math.round(amount).toLocaleString()} via {selectedProvider.toUpperCase()}
                  <ArrowRight className="w-4 h-4" />
                </span>
              )}
            </Button>

            {orderState?.order_id && orderState.provider !== 'upi' && (
              <Button
                type="button"
                variant="outline"
                onClick={handleManualVerify}
                disabled={processing}
                className="w-full h-11 rounded-full text-xs font-bold border-[#E8E6E1]"
              >
                Re-Verify Order Status ({orderState.order_id})
              </Button>
            )}
          </div>
        )}

        <div className="flex items-center justify-center gap-6 pt-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#5A6B5D]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#4A7C59]" /> Server-Verified
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CreditCard className="w-3.5 h-3.5 text-[#7BA4A8]" /> Mobile-Linked PG
          </span>
        </div>
      </motion.div>
    </div>
  );
};

export default PaymentGateway;
