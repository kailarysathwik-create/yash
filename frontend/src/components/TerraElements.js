import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Plane,
  Train,
  Car,
  CloudSun,
  Wind,
  Droplets,
  MapPin,
  Search,
  LoaderCircle,
  CheckCircle2,
  AlertCircle,
  Compass,
  Route,
} from 'lucide-react';
import { tripAPI } from '../api/tripAPI';

/**
 * Animated SVG Route Trajectory Banner with real-time OSRM distance & Open-Meteo weather
 */
export const RouteArcBanner = ({
  fromLocation,
  destination,
  transportMode = 'flight',
  geoContext,
  startDate,
  numDays,
  numPeople,
}) => {
  const route = geoContext?.route;
  const weather = geoContext?.weather;
  const mode = (transportMode || 'flight').toLowerCase();

  const ModeIcon = mode === 'train' ? Train : mode === 'car' ? Car : Plane;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="boarding-pass rounded-[2rem] p-6 md:p-8 overflow-hidden"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        {/* Vector Route Visualization */}
        <div className="flex-1 flex items-center gap-4 md:gap-6">
          <div className="min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">Origin</span>
            <p className="font-display text-xl md:text-2xl font-bold text-[#1C2B23] truncate">{fromLocation || 'Origin'}</p>
            {geoContext?.origin?.state && (
              <p className="text-xs text-[#5A6B5D] truncate">{geoContext.origin.state}</p>
            )}
          </div>

          <div className="flex-1 relative min-w-[110px] py-3">
            <svg viewBox="0 0 240 48" className="w-full h-10 overflow-visible">
              <defs>
                <linearGradient id="terraRouteGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#7BA4A8" />
                  <stop offset="50%" stopColor="#D96C4A" />
                  <stop offset="100%" stopColor="#4A7C59" />
                </linearGradient>
              </defs>
              <path
                d="M 8 36 Q 120 -6 232 36"
                fill="none"
                stroke="rgba(28,43,35,0.12)"
                strokeWidth="2"
                strokeDasharray="5 5"
              />
              <motion.path
                d="M 8 36 Q 120 -6 232 36"
                fill="none"
                stroke="url(#terraRouteGrad)"
                strokeWidth="2.5"
                strokeLinecap="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
              />
              <circle cx="8" cy="36" r="4" fill="#7BA4A8" />
              <circle cx="232" cy="36" r="4" fill="#4A7C59" />
            </svg>
            <motion.div
              animate={{ y: [0, -4, 0] }}
              transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute top-0 left-1/2 -translate-x-1/2 w-9 h-9 rounded-full neu-clay flex items-center justify-center text-[#D96C4A]"
            >
              <ModeIcon className="w-4 h-4" />
            </motion.div>
            <div className="text-center mt-0.5">
              <span className="font-mono text-[11px] font-bold text-[#5A6B5D]">
                {route?.distance_km
                  ? `${route.distance_km} km • ${route.duration_label}`
                  : route?.air_distance_km
                  ? `${route.air_distance_km} km aerial`
                  : mode.toUpperCase()}
              </span>
            </div>
          </div>

          <div className="min-w-0 text-right">
            <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#D96C4A]">Destination</span>
            <p className="font-display text-xl md:text-2xl font-bold text-[#1C2B23] truncate">{destination || 'Destination'}</p>
            {geoContext?.destination?.state && (
              <p className="text-xs text-[#5A6B5D] truncate">{geoContext.destination.state}</p>
            )}
          </div>
        </div>

        {/* Live Telemetry Pills */}
        <div className="flex flex-wrap items-center gap-3 lg:pl-6 lg:border-l lg:border-[#E8E6E1]">
          {weather && (
            <div className="sage-glass rounded-2xl px-4 py-2.5 flex items-center gap-3">
              <CloudSun className="w-5 h-5 text-[#D96C4A] shrink-0" />
              <div>
                <div className="flex items-baseline gap-1.5">
                  <span className="font-display font-bold text-base text-[#1C2B23]">{weather.temperature_c}°C</span>
                  <span className="text-[11px] font-semibold text-[#5A6B5D]">{weather.condition}</span>
                </div>
                <div className="flex items-center gap-2 text-[10px] font-mono text-[#5A6B5D]">
                  <span className="inline-flex items-center gap-0.5"><Droplets className="w-2.5 h-2.5" />{weather.humidity_pct}%</span>
                  <span className="inline-flex items-center gap-0.5"><Wind className="w-2.5 h-2.5" />{weather.wind_kmh} km/h</span>
                </div>
              </div>
            </div>
          )}

          <div className="neu-inset rounded-2xl px-4 py-2.5 text-left">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D]">Manifest Window</p>
            <p className="font-mono text-xs font-bold text-[#1C2B23] mt-0.5">
              {startDate || 'TBD'} • {numDays || 1}D • {numPeople || 1} Pax
            </p>
          </div>
        </div>
      </div>
    </motion.div>
  );
};

/**
 * Custom Horizon Stepper with animated layoutId capsule
 */
export const HorizonStepper = ({ steps, currentStep, onStepClick }) => {
  return (
    <div className="terra-glass rounded-full p-2 inline-flex flex-wrap items-center justify-center gap-1.5 shadow-sm">
      {steps.map((s) => {
        const isActive = currentStep === s.id;
        const isDone = currentStep > s.id;
        const canClick = isDone && typeof onStepClick === 'function';

        return (
          <button
            key={s.id}
            type="button"
            disabled={!canClick}
            onClick={() => canClick && onStepClick(s.id)}
            className={`relative px-4 py-2 rounded-full text-xs font-bold transition-colors flex items-center gap-2 ${
              isActive
                ? 'text-white'
                : isDone
                ? 'text-[#4A7C59] hover:bg-white/60 cursor-pointer'
                : 'text-[#5A6B5D]/60 cursor-default'
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="horizon-active-pill"
                transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                className="absolute inset-0 rounded-full bg-[#D96C4A] shadow-md shadow-[#D96C4A]/25 -z-0"
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5">
              {isDone ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#4A7C59]" />
              ) : (
                <span className={`w-4 h-4 rounded-full text-[10px] flex items-center justify-center font-mono ${isActive ? 'bg-white/25 text-white' : 'bg-[#E8E6E1] text-[#5A6B5D]'}`}>
                  {s.id}
                </span>
              )}
              <span className="hidden sm:inline">{s.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
};

/**
 * Real-Time Indian Railways PNR Live Verification Widget
 */
export const PNRLiveLookup = ({ initialPnr = '', onVerified }) => {
  const [pnr, setPnr] = useState(initialPnr);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);

  const handleCheck = async (e) => {
    e?.preventDefault();
    const cleaned = pnr.replace(/\D/g, '');
    if (cleaned.length !== 10) {
      setResult({ status: 'Error', message: 'Enter a valid 10-digit IRCTC PNR number.' });
      return;
    }
    setLoading(true);
    try {
      const data = await tripAPI.fetchPNRStatus(cleaned);
      setResult(data);
      if (data.status === 'Verified' && typeof onVerified === 'function') {
        onVerified(cleaned, data);
      }
    } catch (err) {
      setResult({
        status: 'Error',
        message: err.response?.data?.detail || 'Live PNR handshake failed.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="neu-clay rounded-3xl p-6 space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#7BA4A8]/15 text-[#7BA4A8] flex items-center justify-center">
            <Compass className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-display font-bold text-sm text-[#1C2B23]">Live IRCTC PNR Telemetry</h4>
            <p className="text-[11px] text-[#5A6B5D]">Verify real-time berth & chart status</p>
          </div>
        </div>
        {result?.status === 'Verified' && (
          <span className="px-3 py-1 rounded-full bg-[#4A7C59]/15 text-[#4A7C59] text-[10px] font-bold uppercase tracking-wider">
            Verified Live
          </span>
        )}
      </div>

      <form onSubmit={handleCheck} className="flex gap-2.5">
        <input
          type="text"
          maxLength={10}
          value={pnr}
          onChange={(e) => setPnr(e.target.value.replace(/\D/g, ''))}
          placeholder="10-digit PNR (e.g. 4215897412)"
          className="neu-inset flex-1 h-11 px-4 rounded-xl font-mono text-sm font-bold text-[#1C2B23] outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="px-5 h-11 rounded-xl bg-[#1C2B23] hover:bg-[#D96C4A] text-white text-xs font-bold transition-colors flex items-center gap-2 disabled:opacity-50"
        >
          {loading ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          <span>Check</span>
        </button>
      </form>

      {result && (
        <div
          className={`rounded-2xl p-4 text-xs border ${
            result.status === 'Verified'
              ? 'bg-[#4A7C59]/10 border-[#4A7C59]/25 text-[#1C2B23]'
              : 'bg-[#E6B861]/15 border-[#E6B861]/30 text-[#1C2B23]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {result.status === 'Verified' ? (
              <CheckCircle2 className="w-4 h-4 text-[#4A7C59] shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#D96C4A] shrink-0 mt-0.5" />
            )}
            <div className="flex-1 space-y-2">
              <p className="font-bold">
                {result.status}: {result.message}
              </p>
              {result.train_name && (
                <p className="font-mono text-[11px] text-[#5A6B5D]">
                  {result.train_name} ({result.train_no}) • {result.boarding} → {result.destination}
                </p>
              )}
              {Array.isArray(result.passengers) && result.passengers.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {result.passengers.map((p, i) => (
                    <div key={i} className="bg-white/70 rounded-lg px-3 py-1.5 font-mono text-[11px] flex justify-between">
                      <span>Pax {p.Number || i + 1}</span>
                      <span className="font-bold text-[#4A7C59]">
                        {p.CurrentStatus || p.BookingStatus} {p.Coach ? `(${p.Coach}/${p.Berth})` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
