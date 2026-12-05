import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import { toPng } from 'html-to-image';
import { tripAPI } from '../api/tripAPI';
import RealTransportSearch from '../components/RealTransportSearch';
import RealStaySearch from '../components/RealStaySearch';
import PaymentGateway from '../components/PaymentGateway';
import { RouteArcBanner, HorizonStepper, PNRLiveLookup } from '../components/TerraElements';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  Calendar,
  CheckCircle2,
  LoaderCircle,
  ShieldCheck,
  Edit3,
  Save,
  RefreshCw,
  Plus,
  Trash2,
  Download,
  Send,
  CloudSun,
  MapPin,
  ArrowRight,
  UserPlus,
  Camera,
} from 'lucide-react';

const PLANNER_STEPS = [
  { id: 1, label: 'Transit' },
  { id: 2, label: 'Stays' },
  { id: 3, label: 'Itinerary' },
  { id: 4, label: 'Travelers' },
  { id: 5, label: 'Verify' },
  { id: 6, label: 'Settle' },
];

const TripPlanner = () => {
  const { tripId } = useParams();
  const navigate = useNavigate();
  const customerRef = useRef(null);
  const agencyRef = useRef(null);
  const videoRef = useRef(null);

  const [trip, setTrip] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(1);
  const [geoContext, setGeoContext] = useState(null);

  const [transportOptions, setTransportOptions] = useState({ onward: [], return: [] });
  const [transportMeta, setTransportMeta] = useState(null);
  const [stayOptions, setStayOptions] = useState([]);
  const [stayMeta, setStayMeta] = useState(null);

  const [selectedTransport, setSelectedTransport] = useState({
    onward: null,
    return: null,
    cab_mode: null,
    agency_charge: 0,
    num_cabs: 1,
    number_plate: '',
    onward_pnr: '',
    return_pnr: '',
  });
  const [selectedStays, setSelectedStays] = useState([]);
  const [itinerary, setItinerary] = useState([]);
  const [editingItinerary, setEditingItinerary] = useState(false);
  const [resyncingPlan, setResyncingPlan] = useState(false);
  const [orchestrating, setOrchestrating] = useState(false);

  const [manualAgencyCharge, setManualAgencyCharge] = useState(0);
  const [passengers, setPassengers] = useState([]);
  const [faceCaptureEnabled, setFaceCaptureEnabled] = useState(false);
  const [capturedImage, setCapturedImage] = useState(null);
  const [isHistory, setIsHistory] = useState(false);
  const [dispatching, setDispatching] = useState(false);

  const loadTripState = useCallback(async () => {
    try {
      const [tripData, u] = await Promise.all([
        tripAPI.getTrip(tripId),
        tripAPI.auth.getMe(),
      ]);
      setTrip(tripData);
      setUser(u);

      // Hydrate or fetch real-time geo/weather context
      if (tripData.geo_context?.weather || tripData.geo_context?.route) {
        setGeoContext(tripData.geo_context);
      } else if (tripData.from_location && tripData.destination) {
        tripAPI
          .getRouteContext(tripData.from_location, tripData.destination, tripData.start_date, tripData.num_days)
          .then((ctx) => setGeoContext(ctx))
          .catch(() => {});
      }

      // Hydrate stored options & selections
      if (tripData.transport_options) {
        setTransportOptions({
          onward: tripData.transport_options.onward || [],
          return: tripData.transport_options.return || [],
        });
        if (tripData.transport_options.meta) setTransportMeta(tripData.transport_options.meta);
      }
      if (Array.isArray(tripData.stay_options)) {
        setStayOptions(tripData.stay_options);
      }

      const selT = tripData.selected_transport && typeof tripData.selected_transport === 'object'
        ? tripData.selected_transport
        : { onward: null, return: null };

      setSelectedTransport({
        onward: selT.onward || null,
        return: selT.return || null,
        cab_mode: selT.cab_mode || null,
        agency_charge: selT.agency_charge || 0,
        num_cabs: tripData.num_cabs || selT.num_cabs || 1,
        number_plate: tripData.number_plate || selT.number_plate || '',
        onward_pnr: tripData.onward_pnr || selT.onward_pnr || '',
        return_pnr: tripData.return_pnr || selT.return_pnr || '',
      });

      const selStays = Array.isArray(tripData.selected_stays) ? tripData.selected_stays : [];
      setSelectedStays(selStays);

      const days = Array.isArray(tripData.itinerary)
        ? tripData.itinerary
        : tripData.itinerary?.days || [];
      setItinerary(days);

      setManualAgencyCharge(Number(tripData.agency_charge || 0));

      if (tripData.tourists && tripData.tourists.length > 0) {
        setPassengers(
          tripData.tourists.map((t) => ({
            name: t.name || '',
            age: t.age?.toString() || '',
            gender: t.gender || '',
            proof: t.proof || '',
            is_primary: Boolean(t.is_primary),
            phone: t.phone || tripData.contact_phone || '',
            email: t.email || tripData.contact_email || '',
          }))
        );
      } else {
        const count = Math.max(1, Number(tripData.num_people || 1));
        setPassengers(
          Array.from({ length: count }, (_, idx) => ({
            name: '',
            age: '',
            gender: '',
            proof: '',
            is_primary: idx === 0,
            phone: '',
            email: '',
          }))
        );
      }

      // Check if URL returned from Payment Gateway
      const searchParams = new URLSearchParams(window.location.search);
      if (searchParams.get('order_id')) {
        setStep(6);
      } else if (tripData.status === 'completed' || tripData.transaction_id) {
        setIsHistory(true);
        setStep(7);
      } else if (tripData.tourists && tripData.tourists.length > 0) {
        setStep(6);
      } else if (days.length > 0 && selStays.length > 0) {
        setStep(4);
      } else if (selStays.length > 0) {
        setStep(3);
      } else if (selT.onward) {
        setStep(2);
      } else {
        setStep(1);
      }
    } catch (error) {
      toast.error('Failed to load trip mission');
      navigate('/dashboard');
    } finally {
      setLoading(false);
    }
  }, [tripId, navigate]);

  useEffect(() => {
    loadTripState();
  }, [loadTripState]);

  // Parallel real-time orchestration on Step 1 if options not loaded yet
  const runOrchestration = useCallback(async () => {
    if (orchestrating) return;
    setOrchestrating(true);
    try {
      const r = await tripAPI.orchestrateTrip(tripId);
      setTransportOptions(r.transports || { onward: [], return: [] });
      setTransportMeta(r.transportMeta || null);
      setStayOptions(r.stays || []);
      setStayMeta(r.stayMeta || null);
      if (Array.isArray(r.itinerary) && r.itinerary.length > 0) {
        setItinerary(r.itinerary);
      }
    } catch (e) {
      toast.error('Live feed sync partially delayed; manual inputs remain ready.');
    } finally {
      setOrchestrating(false);
    }
  }, [tripId, orchestrating]);

  useEffect(() => {
    if (!loading && step === 1 && transportOptions.onward.length === 0 && !transportMeta && !orchestrating) {
      runOrchestration();
    }
  }, [loading, step, transportOptions.onward.length, transportMeta, orchestrating, runOrchestration]);

  // Camera controller for Step 5
  useEffect(() => {
    let stream = null;
    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) return;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        toast.info('Camera unavailable or permission denied. You can skip checkpoint.');
      }
    };
    if (step === 5 && !capturedImage) {
      startCamera();
    }
    return () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [step, capturedImage]);

  // Step 1 -> Persist Transport
  const handleSelectTransport = async (val) => {
    setSelectedTransport(val);
    try {
      await tripAPI.selectTransport(tripId, val);
      toast.success('Transit synchronized');
      setStep(2);
    } catch {
      toast.error('Failed to save transport selection');
    }
  };

  // Step 2 -> Persist Stays
  const handleConfirmStays = async () => {
    try {
      setSaving(true);
      await tripAPI.selectStays(tripId, { stays: selectedStays });
      toast.success('Stays saved to manifest');
      setStep(3);
    } catch {
      toast.error('Failed to save stay selection');
    } finally {
      setSaving(false);
    }
  };

  // Step 3 -> Resync or Save Itinerary
  const handleResyncItinerary = async () => {
    setResyncingPlan(true);
    try {
      const res = await tripAPI.resyncItinerary(tripId, {
        selected_transport: selectedTransport,
        stays: selectedStays,
        onward_pnr: selectedTransport.onward_pnr,
        return_pnr: selectedTransport.return_pnr,
      });
      const days = res.itinerary?.days || [];
      setItinerary(days);
      toast.success('Itinerary re-synced with your chosen transit, stays & live weather!');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'AI resync failed');
    } finally {
      setResyncingPlan(false);
    }
  };

  const handleSaveEditedItinerary = async () => {
    setSaving(true);
    try {
      await tripAPI.updateItinerary(tripId, { days: itinerary });
      setEditingItinerary(false);
      toast.success('Itinerary changes saved');
    } catch {
      toast.error('Failed to save itinerary');
    } finally {
      setSaving(false);
    }
  };

  // Cost calculation helper
  const numPeople = Math.max(1, Number(trip?.num_people || 1));
  const calcLegPrice = (leg) => {
    if (!leg) return 0;
    if (leg.total_price != null) return Number(leg.total_price) || 0;
    if (leg.type === 'car') return Number(leg.price) || 0;
    return (Number(leg.price) || 0) * numPeople;
  };
  const transportCost =
    calcLegPrice(selectedTransport.onward) +
    calcLegPrice(selectedTransport.return) +
    Number(selectedTransport.agency_charge || 0);
  const staysCost = selectedStays.reduce((acc, s) => acc + Number(s.price || 0), 0);
  const grandTotal = Math.round(transportCost + staysCost + Number(manualAgencyCharge || 0));

  const downloadImage = async (ref, filename, label) => {
    if (!ref.current) return;
    try {
      const dataUrl = await toPng(ref.current, { quality: 1.0, pixelRatio: 2, backgroundColor: '#FFFFFF' });
      const link = document.createElement('a');
      link.download = filename;
      link.href = dataUrl;
      link.click();
      toast.success(`${label} downloaded`);
    } catch {
      toast.error(`Failed to capture ${label}`);
    }
  };

  const handleDispatchManifest = async () => {
    const lead = passengers.find((p) => p.is_primary) || passengers[0] || {};
    const emails = [lead.email, trip?.contact_email].filter(Boolean);
    const phones = [lead.phone, trip?.contact_phone].filter(Boolean);
    const summaryText = [
      `Y.A.S.H Travel Blueprint — ${user?.organization || 'Agency'}`,
      `Route: ${trip?.from_location} → ${trip?.destination} (${trip?.start_date}, ${trip?.num_days} Days)`,
      `Transit: ${selectedTransport.onward?.provider || 'Confirmed'} ${selectedTransport.onward?.vehicle_id || ''}`,
      `Stay: ${selectedStays.map((s) => `${s.name} (${s.nights}N)`).join(', ') || 'Confirmed'}`,
      `Total Settled: ₹${(trip?.total_amount || grandTotal).toLocaleString()} (Ref: ${trip?.transaction_id || tripId})`,
    ].join('\n');

    setDispatching(true);
    try {
      const res = await tripAPI.sendManifest({
        emails: [...new Set(emails)],
        phones: [...new Set(phones)],
        subject: `Travel Blueprint: ${trip?.from_location} → ${trip?.destination}`,
        manifest: summaryText,
      });
      toast.success(res.message);
      if (Array.isArray(res.whatsapp_links) && res.whatsapp_links.length > 0) {
        window.open(res.whatsapp_links[0], '_blank');
      }
    } catch {
      toast.error('Dispatch request failed');
    } finally {
      setDispatching(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F7F5F0] gap-4">
        <LoaderCircle className="w-10 h-10 text-[#D96C4A] animate-spin" />
        <p className="font-mono text-xs uppercase tracking-[0.25em] text-[#5A6B5D]">
          Loading Live Mission
        </p>
      </div>
    );
  }

  const leadPassenger = passengers.find((p) => p.is_primary) || passengers[0] || {};

  return (
    <div className="min-h-screen pb-32 text-[#1C2B23]">
      <main className="max-w-7xl mx-auto px-5 sm:px-6 pt-8 md:pt-12 space-y-8">
        {/* Top Route Telemetry Banner */}
        <RouteArcBanner
          fromLocation={trip?.from_location}
          destination={trip?.destination}
          transportMode={trip?.transport_mode}
          geoContext={geoContext}
          startDate={trip?.start_date}
          numDays={trip?.num_days}
          numPeople={trip?.num_people}
        />

        {/* Horizontal Morphing Stepper */}
        {!isHistory && step <= 6 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <HorizonStepper
              steps={PLANNER_STEPS}
              currentStep={step}
              onStepClick={(s) => setStep(s)}
            />
            {orchestrating && (
              <div className="sage-glass rounded-full px-4 py-2 inline-flex items-center gap-2 text-xs font-bold text-[#1C2B23]">
                <LoaderCircle className="w-3.5 h-3.5 text-[#D96C4A] animate-spin" />
                <span>Syncing live feeds...</span>
              </div>
            )}
          </div>
        )}

        {/* Step Content Slide Carousel */}
        <AnimatePresence mode="wait">
          {/* STEP 1: TRANSIT */}
          {step === 1 && (
            <motion.div
              key="step1"
              initial={{ opacity: 0, x: 32 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -32 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            >
              <RealTransportSearch
                options={transportOptions}
                feedMeta={transportMeta}
                initialPeople={numPeople}
                tripData={trip}
                initialSelection={selectedTransport}
                retrying={orchestrating}
                onRetry={runOrchestration}
                onSelect={handleSelectTransport}
              />
            </motion.div>
          )}

          {/* STEP 2: STAYS */}
          {step === 2 && (
            <motion.div
              key="step2"
              initial={{ opacity: 0, x: 32 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -32 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            >
              <RealStaySearch
                options={stayOptions}
                stayMeta={stayMeta}
                tripData={trip}
                numDays={trip?.num_days || 1}
                selectedStays={selectedStays}
                onAddStay={(opt) => setSelectedStays((prev) => [...prev, opt])}
                onRemoveStay={(idx) => setSelectedStays((prev) => prev.filter((_, i) => i !== idx))}
                onContinue={handleConfirmStays}
              />
            </motion.div>
          )}

          {/* STEP 3: AI ITINERARY + LIVE WEATHER + PNR */}
          {step === 3 && (
            <motion.div
              key="step3"
              initial={{ opacity: 0, x: 32 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -32 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-6"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
                    Groq Llama 3.3 • Weather &amp; Landmark Grounded
                  </span>
                  <h2 className="font-display text-3xl font-bold text-[#1C2B23] mt-1">
                    Day-by-Day Itinerary
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleResyncItinerary}
                    disabled={resyncingPlan}
                    className="rounded-full h-11 px-5 text-xs font-bold neu-clay border-white"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${resyncingPlan ? 'animate-spin' : ''}`} />
                    {resyncingPlan ? 'Re-syncing AI...' : 'Sync AI with Selections'}
                  </Button>

                  {editingItinerary ? (
                    <Button
                      type="button"
                      onClick={handleSaveEditedItinerary}
                      disabled={saving}
                      className="rounded-full h-11 px-5 text-xs font-bold bg-[#4A7C59] text-white"
                    >
                      <Save className="w-3.5 h-3.5 mr-1.5" /> Save Edits
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setEditingItinerary(true)}
                      className="rounded-full h-11 px-5 text-xs font-bold neu-clay border-white"
                    >
                      <Edit3 className="w-3.5 h-3.5 mr-1.5" /> Edit Plan
                    </Button>
                  )}
                </div>
              </div>

              {/* Live Weather Forecast Strip */}
              {geoContext?.weather?.forecast?.length > 0 && (
                <div className="neu-clay rounded-3xl p-5 flex items-center gap-4 overflow-x-auto">
                  <div className="flex items-center gap-2 shrink-0 pr-3 border-r border-[#E8E6E1]">
                    <CloudSun className="w-5 h-5 text-[#D96C4A]" />
                    <span className="text-xs font-bold text-[#1C2B23]">Open-Meteo Forecast</span>
                  </div>
                  <div className="flex gap-3">
                    {geoContext.weather.forecast.slice(0, trip?.num_days || 5).map((f) => (
                      <div key={f.date} className="sage-glass rounded-2xl px-3.5 py-2 shrink-0 text-xs">
                        <p className="font-mono text-[10px] text-[#5A6B5D]">{f.date}</p>
                        <p className="font-bold text-[#1C2B23]">
                          {f.temp_min_c}°–{f.temp_max_c}°C • {f.condition}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Verified Nearby OSM Landmarks */}
              {geoContext?.landmarks?.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] mr-1">
                    Verified Nearby Landmarks:
                  </span>
                  {geoContext.landmarks.slice(0, 8).map((lm, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/80 border border-[#E8E6E1] text-[11px] font-semibold text-[#1C2B23]"
                    >
                      <MapPin className="w-3 h-3 text-[#D96C4A]" /> {lm.name}
                    </span>
                  ))}
                </div>
              )}

              {/* Day Cards */}
              {itinerary.length === 0 ? (
                <div className="neu-clay rounded-3xl p-10 text-center space-y-4">
                  <p className="font-display font-bold text-xl text-[#1C2B23]">
                    No itinerary generated yet
                  </p>
                  <Button
                    type="button"
                    onClick={handleResyncItinerary}
                    disabled={resyncingPlan}
                    className="rounded-full bg-[#D96C4A] text-white px-8 h-12 font-bold"
                  >
                    {resyncingPlan ? 'Generating...' : 'Generate Real-Time AI Itinerary'}
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5">
                  {itinerary.map((day, idx) => (
                    <div key={idx} className="boarding-pass rounded-3xl p-6 sm:p-8 space-y-4">
                      <div className="flex items-center justify-between gap-4">
                        {editingItinerary ? (
                          <input
                            value={day.title}
                            onChange={(e) => {
                              const next = [...itinerary];
                              next[idx] = { ...next[idx], title: e.target.value };
                              setItinerary(next);
                            }}
                            className="neu-inset flex-1 h-11 px-4 rounded-xl font-display font-bold text-lg text-[#1C2B23] outline-none"
                          />
                        ) : (
                          <h3 className="font-display text-2xl font-bold text-[#1C2B23]">
                            Day {day.day || idx + 1}: {day.title}
                          </h3>
                        )}
                        <Calendar className="w-5 h-5 text-[#D96C4A] shrink-0" />
                      </div>

                      <div className="space-y-2.5">
                        {(day.activities || []).map((act, aIdx) => (
                          <div key={aIdx} className="flex items-center gap-2.5">
                            {editingItinerary ? (
                              <>
                                <input
                                  value={act}
                                  onChange={(e) => {
                                    const next = [...itinerary];
                                    const acts = [...(next[idx].activities || [])];
                                    acts[aIdx] = e.target.value;
                                    next[idx] = { ...next[idx], activities: acts };
                                    setItinerary(next);
                                  }}
                                  className="neu-inset flex-1 h-10 px-3.5 rounded-xl text-sm font-medium outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = [...itinerary];
                                    const acts = (next[idx].activities || []).filter((_, j) => j !== aIdx);
                                    next[idx] = { ...next[idx], activities: acts };
                                    setItinerary(next);
                                  }}
                                  className="p-2 text-[#C94A4A] hover:bg-[#C94A4A]/10 rounded-lg"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            ) : (
                              <div className="w-full p-3.5 rounded-2xl bg-[#EFECE4]/70 text-sm font-medium text-[#1C2B23]">
                                {act}
                              </div>
                            )}
                          </div>
                        ))}
                        {editingItinerary && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = [...itinerary];
                              next[idx] = {
                                ...next[idx],
                                activities: [...(next[idx].activities || []), '04:00 PM - New Activity'],
                              };
                              setItinerary(next);
                            }}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#D96C4A] pt-1"
                          >
                            <Plus className="w-3.5 h-3.5" /> Add Activity
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Live PNR Check when rail mode or PNR entered */}
              {(trip?.transport_mode === 'train' || selectedTransport.onward_pnr) && (
                <PNRLiveLookup initialPnr={selectedTransport.onward_pnr} />
              )}

              <div className="flex justify-center pt-4">
                <Button
                  type="button"
                  onClick={() => setStep(4)}
                  className="bg-[#1C2B23] hover:bg-[#D96C4A] text-white rounded-full h-14 px-10 font-bold text-base shadow-lg"
                >
                  Continue to Traveler Manifest <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </div>
            </motion.div>
          )}

          {/* STEP 4: TRAVELERS (PERSONNEL MATRIX) */}
          {step === 4 && (
            <motion.div
              key="step4"
              initial={{ opacity: 0, x: 32 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -32 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-6"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
                    Passenger Roster
                  </span>
                  <h2 className="font-display text-3xl font-bold text-[#1C2B23] mt-1">
                    Traveler Details
                  </h2>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setPassengers((prev) => [
                      ...prev,
                      { name: '', age: '', gender: '', proof: '', is_primary: false, phone: '', email: '' },
                    ])
                  }
                  className="rounded-full h-10 px-4 text-xs font-bold neu-clay border-white self-start"
                >
                  <UserPlus className="w-3.5 h-3.5 mr-1.5" /> Add Traveler
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {passengers.map((p, idx) => (
                  <div key={idx} className="boarding-pass rounded-3xl p-6 sm:p-8 space-y-5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#7BA4A8]">
                        Traveler #{idx + 1}
                      </span>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-2 text-xs font-bold text-[#1C2B23] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={p.is_primary}
                            onChange={(e) => {
                              const next = passengers.map((pax, i) => ({
                                ...pax,
                                is_primary: i === idx ? e.target.checked : false,
                              }));
                              setPassengers(next);
                            }}
                            className="w-4 h-4 accent-[#D96C4A]"
                          />
                          Lead Contact
                        </label>
                        {passengers.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setPassengers((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-[#C94A4A] p-1"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <Label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                          Full Legal Name *
                        </Label>
                        <Input
                          placeholder="As on Govt ID / Passport"
                          value={p.name}
                          onChange={(e) => {
                            const next = [...passengers];
                            next[idx].name = e.target.value;
                            setPassengers(next);
                          }}
                          className="neu-inset h-12 px-4 rounded-xl border-none mt-1 font-semibold"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <Label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                            Age
                          </Label>
                          <Input
                            type="number"
                            placeholder="28"
                            value={p.age}
                            onChange={(e) => {
                              const next = [...passengers];
                              next[idx].age = e.target.value;
                              setPassengers(next);
                            }}
                            className="neu-inset h-12 px-3 rounded-xl border-none mt-1 font-mono font-bold"
                          />
                        </div>
                        <div>
                          <Label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                            Gender
                          </Label>
                          <select
                            value={p.gender}
                            onChange={(e) => {
                              const next = [...passengers];
                              next[idx].gender = e.target.value;
                              setPassengers(next);
                            }}
                            className="neu-inset w-full h-12 px-3 rounded-xl mt-1 text-sm font-semibold outline-none"
                          >
                            <option value="">Select</option>
                            <option value="Male">Male</option>
                            <option value="Female">Female</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>
                        <div>
                          <Label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                            ID Proof
                          </Label>
                          <Input
                            placeholder="Aadhaar / Ppt"
                            value={p.proof}
                            onChange={(e) => {
                              const next = [...passengers];
                              next[idx].proof = e.target.value;
                              setPassengers(next);
                            }}
                            className="neu-inset h-12 px-3 rounded-xl border-none mt-1 font-mono text-xs"
                          />
                        </div>
                      </div>

                      {p.is_primary && (
                        <div className="pt-4 border-t border-[#E8E6E1] space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <Label className="text-[10px] font-bold uppercase tracking-wider text-[#D96C4A]">
                                Lead Mobile Number *
                              </Label>
                              <Input
                                placeholder="+91 98765 43210"
                                value={p.phone}
                                onChange={(e) => {
                                  const next = [...passengers];
                                  next[idx].phone = e.target.value;
                                  setPassengers(next);
                                }}
                                className="neu-inset h-12 px-4 rounded-xl border-none mt-1 font-mono font-bold"
                              />
                            </div>
                            <div>
                              <Label className="text-[10px] font-bold uppercase tracking-wider text-[#D96C4A]">
                                Lead Email
                              </Label>
                              <Input
                                type="email"
                                placeholder="lead@email.com"
                                value={p.email}
                                onChange={(e) => {
                                  const next = [...passengers];
                                  next[idx].email = e.target.value;
                                  setPassengers(next);
                                }}
                                className="neu-inset h-12 px-4 rounded-xl border-none mt-1 font-semibold"
                              />
                            </div>
                          </div>

                          <label className="flex items-center gap-3 p-3.5 rounded-2xl sage-glass cursor-pointer text-xs font-bold text-[#1C2B23]">
                            <input
                              type="checkbox"
                              checked={faceCaptureEnabled}
                              onChange={(e) => setFaceCaptureEnabled(e.target.checked)}
                              className="w-4 h-4 accent-[#D96C4A]"
                            />
                            <Camera className="w-4 h-4 text-[#D96C4A]" />
                            <span>Capture optional traveler photo verification on next step</span>
                          </label>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-center pt-4">
                <Button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    const lead = passengers.find((px) => px.is_primary) || passengers[0];
                    if (!lead?.name?.trim() || !lead?.phone?.trim()) {
                      toast.error('Lead traveler name and mobile number are required.');
                      return;
                    }
                    setSaving(true);
                    try {
                      await tripAPI.updateTouristDetails(tripId, {
                        tourists: passengers,
                        contact_phone: lead.phone,
                        contact_email: lead.email || '',
                        agency_charge: manualAgencyCharge,
                        num_cabs: selectedTransport.num_cabs || 1,
                        number_plate: selectedTransport.number_plate || '',
                      });
                      toast.success('Traveler roster saved');
                      setStep(faceCaptureEnabled ? 5 : 6);
                    } catch {
                      toast.error('Failed to save traveler details');
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="bg-[#1C2B23] hover:bg-[#D96C4A] text-white rounded-full h-14 px-12 font-bold text-base shadow-lg"
                >
                  {saving ? 'Saving Roster...' : 'Proceed to Settlement'}
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </div>
            </motion.div>
          )}

          {/* STEP 5: OPTIONAL VISUAL IDENTITY CHECKPOINT */}
          {step === 5 && (
            <motion.div
              key="step5"
              initial={{ opacity: 0, x: 32 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -32 }}
              className="max-w-xl mx-auto space-y-6 text-center"
            >
              <h2 className="font-display text-3xl font-bold text-[#1C2B23]">Identity Checkpoint</h2>
              <div className="boarding-pass rounded-3xl overflow-hidden p-3">
                {!capturedImage ? (
                  <div className="aspect-video bg-[#1C2B23] rounded-2xl overflow-hidden relative">
                    <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover" />
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-40 h-52 border-2 border-dashed border-white/60 rounded-full pointer-events-none" />
                  </div>
                ) : (
                  <img src={capturedImage} alt="Traveler checkpoint" className="w-full aspect-video object-cover rounded-2xl" />
                )}
              </div>

              <div className="flex flex-wrap justify-center gap-3">
                {!capturedImage ? (
                  <>
                    <Button
                      type="button"
                      onClick={() => {
                        const v = videoRef.current;
                        if (v && v.videoWidth) {
                          const c = document.createElement('canvas');
                          c.width = v.videoWidth;
                          c.height = v.videoHeight;
                          c.getContext('2d').drawImage(v, 0, 0);
                          setCapturedImage(c.toDataURL('image/png'));
                        } else {
                          toast.error('Camera stream not ready');
                        }
                      }}
                      className="rounded-full bg-[#D96C4A] text-white h-12 px-8 font-bold"
                    >
                      Capture Photo
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setStep(6)}
                      className="rounded-full h-12 px-6 font-bold border-[#E8E6E1]"
                    >
                      Skip Checkpoint
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCapturedImage(null)}
                      className="rounded-full h-12 px-6 font-bold"
                    >
                      Retake
                    </Button>
                    <Button
                      type="button"
                      onClick={() => setStep(6)}
                      className="rounded-full bg-[#1C2B23] text-white h-12 px-8 font-bold"
                    >
                      Confirm &amp; Continue
                    </Button>
                  </>
                )}
              </div>
            </motion.div>
          )}

          {/* STEP 6: PAYMENT GATEWAY CHECKOUT */}
          {step === 6 && (
            <motion.div
              key="step6"
              initial={{ opacity: 0, x: 32 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -32 }}
              className="space-y-8"
            >
              <div className="max-w-2xl mx-auto boarding-pass rounded-3xl p-6 sm:p-8 space-y-4">
                <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
                  Itemized Cost Breakdown
                </span>
                <div className="space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-[#5A6B5D]">Transit Allocation</span>
                    <span className="font-mono font-bold">₹{Math.round(transportCost).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5A6B5D]">Stays Allocation ({selectedStays.length} property)</span>
                    <span className="font-mono font-bold">₹{Math.round(staysCost).toLocaleString()}</span>
                  </div>
                  <div className="flex items-center justify-between gap-4 pt-2 border-t border-[#E8E6E1]">
                    <span className="font-bold text-[#1C2B23]">Agency Service Fee (₹)</span>
                    <Input
                      type="number"
                      min="0"
                      value={manualAgencyCharge}
                      onChange={(e) => setManualAgencyCharge(Number(e.target.value) || 0)}
                      className="neu-inset w-36 h-10 text-right font-mono font-bold border-none rounded-xl"
                    />
                  </div>
                </div>
              </div>

              <PaymentGateway
                tripId={tripId}
                amount={grandTotal}
                agencyCharge={manualAgencyCharge}
                customerPhone={leadPassenger.phone || trip?.contact_phone || user?.phone}
                customerEmail={leadPassenger.email || trip?.contact_email || user?.email}
                customerName={leadPassenger.name || user?.organization}
                onComplete={async () => {
                  const updated = await tripAPI.getTrip(tripId);
                  setTrip(updated);
                  setIsHistory(true);
                  setStep(7);
                }}
              />
            </motion.div>
          )}

          {/* STEP 7: SYNTHESIZED BLUEPRINTS (CUSTOMER + AGENCY MASTER) */}
          {step === 7 && (
            <motion.div
              key="step7"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              className="space-y-10"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#4A7C59]">
                    Settlement Verified • Ref {trip?.transaction_id || tripId.slice(-8)}
                  </span>
                  <h2 className="font-display text-4xl font-bold text-[#1C2B23] mt-1">
                    Synthesized Travel Manifests
                  </h2>
                </div>

                <div className="flex flex-wrap gap-3">
                  <Button
                    type="button"
                    onClick={() => downloadImage(customerRef, `YASH_Voyager_${trip?.destination}.png`, 'Voyager Copy')}
                    className="rounded-full h-11 px-5 bg-[#7BA4A8] hover:bg-[#658D91] text-white text-xs font-bold"
                  >
                    <Download className="w-3.5 h-3.5 mr-1.5" /> Voyager Copy
                  </Button>
                  <Button
                    type="button"
                    onClick={() => downloadImage(agencyRef, `YASH_Agency_${trip?.destination}.png`, 'Agency Master')}
                    className="rounded-full h-11 px-5 bg-[#1C2B23] hover:bg-[#D96C4A] text-white text-xs font-bold"
                  >
                    <Download className="w-3.5 h-3.5 mr-1.5" /> Agency Master
                  </Button>
                  <Button
                    type="button"
                    onClick={handleDispatchManifest}
                    disabled={dispatching}
                    className="rounded-full h-11 px-5 bg-[#D96C4A] hover:bg-[#C55B39] text-white text-xs font-bold"
                  >
                    <Send className="w-3.5 h-3.5 mr-1.5" /> {dispatching ? 'Dispatching...' : 'Send via WhatsApp / Email'}
                  </Button>
                </div>
              </div>

              {/* CUSTOMER VOYAGER COPY */}
              <div ref={customerRef} className="max-w-4xl mx-auto boarding-pass rounded-[2.5rem] overflow-hidden">
                <div className="bg-[#1C2B23] text-white p-8 sm:p-12 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[#7BA4A8]">
                      {user?.organization || 'Y.A.S.H Agency'} • Voyager Pass
                    </p>
                    <h3 className="font-display text-3xl sm:text-4xl font-bold mt-2">
                      {trip?.from_location} → {trip?.destination}
                    </h3>
                    <p className="font-mono text-xs text-white/70 mt-1">
                      {trip?.start_date} • {trip?.num_days} Days • {trip?.num_people} Travelers
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    {capturedImage && (
                      <img src={capturedImage} alt="Lead traveler" className="w-16 h-16 rounded-2xl object-cover border-2 border-white/30" />
                    )}
                    <div className="stamp-seal px-3 py-1.5 rounded-lg text-[#E6B861] text-[10px] font-black uppercase">
                      Confirmed
                    </div>
                  </div>
                </div>

                <div className="p-8 sm:p-12 space-y-8">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="neu-inset rounded-2xl p-5 space-y-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#D96C4A]">
                        Onward &amp; Return Transit
                      </p>
                      <p className="font-display font-bold text-lg text-[#1C2B23]">
                        {selectedTransport.onward?.provider || 'Confirmed Transit'}{' '}
                        {selectedTransport.onward?.vehicle_id ? `(${selectedTransport.onward.vehicle_id})` : ''}
                      </p>
                      {selectedTransport.onward?.departure_time && (
                        <p className="font-mono text-xs text-[#5A6B5D]">
                          Departs: {selectedTransport.onward.departure_time}
                        </p>
                      )}
                      {selectedTransport.return && (
                        <p className="font-mono text-xs text-[#5A6B5D] pt-1 border-t border-[#E8E6E1]">
                          Return: {selectedTransport.return.provider} ({selectedTransport.return.vehicle_id})
                        </p>
                      )}
                    </div>

                    <div className="neu-inset rounded-2xl p-5 space-y-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#7BA4A8]">
                        Accommodations
                      </p>
                      {selectedStays.length > 0 ? (
                        selectedStays.map((s, i) => (
                          <div key={i} className="text-sm font-bold text-[#1C2B23]">
                            {s.name} <span className="text-xs font-mono text-[#5A6B5D]">({s.nights} Nights)</span>
                          </div>
                        ))
                      ) : (
                        <p className="text-sm text-[#5A6B5D]">Self-arranged stay</p>
                      )}
                    </div>
                  </div>

                  {itinerary.length > 0 && (
                    <div className="space-y-4">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                        Curated Day Schedule
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {itinerary.map((d, i) => (
                          <div key={i} className="bg-[#F7F5F0] rounded-2xl p-4 border border-[#E8E6E1] space-y-2">
                            <p className="font-display font-bold text-sm text-[#1C2B23]">
                              Day {d.day || i + 1}: {d.title}
                            </p>
                            <ul className="space-y-1 text-xs text-[#5A6B5D]">
                              {(d.activities || []).slice(0, 4).map((a, j) => (
                                <li key={j}>• {a}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="boarding-divider" />

                  <div className="flex flex-wrap justify-between items-center text-[11px] font-mono text-[#5A6B5D]">
                    <span>{user?.organization || 'Y.A.S.H Partner'} • {user?.phone || ''}</span>
                    <span>Y.A.S.H crafted by KPN Studios</span>
                  </div>
                </div>
              </div>

              {/* AGENCY MASTER RECORD */}
              <div ref={agencyRef} className="max-w-4xl mx-auto boarding-pass rounded-[2.5rem] overflow-hidden">
                <div className="bg-[#D96C4A] text-white p-8 sm:p-10 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-white/80">
                      Agency Master Settlement Record
                    </p>
                    <h3 className="font-display text-3xl font-bold mt-1">{user?.organization || 'Y.A.S.H Hub'}</h3>
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="font-display text-3xl font-bold">
                      ₹{Number(trip?.total_amount || grandTotal).toLocaleString()}
                    </p>
                    <p className="font-mono text-xs text-white/80">TX: {trip?.transaction_id || 'VERIFIED'}</p>
                  </div>
                </div>

                <div className="p-8 sm:p-10 space-y-6">
                  <div className="overflow-x-auto rounded-2xl border border-[#E8E6E1]">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#EFECE4] text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                        <tr>
                          <th className="p-4">Traveler</th>
                          <th className="p-4">Age / Gender</th>
                          <th className="p-4">Proof</th>
                          <th className="p-4">Contact</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8E6E1]">
                        {passengers.map((p, i) => (
                          <tr key={i}>
                            <td className="p-4 font-bold text-[#1C2B23]">
                              {p.name} {p.is_primary && <span className="text-[10px] text-[#4A7C59] ml-1">(Lead)</span>}
                            </td>
                            <td className="p-4 text-[#5A6B5D]">{p.age || '-'} • {p.gender || '-'}</td>
                            <td className="p-4 font-mono text-xs text-[#5A6B5D]">{p.proof || '-'}</td>
                            <td className="p-4 font-mono text-xs text-[#1C2B23]">{p.phone || trip?.contact_phone || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex justify-between text-[11px] font-mono text-[#5A6B5D]">
                    <span>Ref: {tripId}</span>
                    <span>Y.A.S.H crafted by KPN Studios</span>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
};

export default TripPlanner;
