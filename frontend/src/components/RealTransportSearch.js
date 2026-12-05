import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plane,
  Train,
  Car,
  ArrowRight,
  Building2,
  Plus,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { Button } from './ui/button';
import { toast } from 'sonner';

const RealTransportSearch = ({
  options,
  feedMeta,
  onSelect,
  onRetry,
  retrying = false,
  initialPeople = 1,
  tripData,
  initialSelection,
}) => {
  const [activeTab, setActiveTab] = useState('onward');
  const [selections, setSelections] = useState({
    onward: initialSelection?.onward || null,
    return: initialSelection?.return || null,
  });
  const [onwardPnr, setOnwardPnr] = useState(tripData?.onward_pnr || '');
  const [returnPnr, setReturnPnr] = useState(tripData?.return_pnr || '');

  // Cab mode state
  const [cabMode, setCabMode] = useState(initialSelection?.cab_mode || null);
  const [agencyCabCharge, setAgencyCabCharge] = useState(initialSelection?.onward?.price || '');
  const [numCabs, setNumCabs] = useState(initialSelection?.num_cabs || 1);
  const [numberPlate, setNumberPlate] = useState(initialSelection?.number_plate || '');
  const [cabProvider, setCabProvider] = useState(initialSelection?.onward?.provider || 'Agency Arranged Cab');

  // Manual confirmed ticket entry (when agency has direct airline/IRCTC PNR or upstream API key unavailable)
  const [showManual, setShowManual] = useState(false);
  const [manualTicket, setManualTicket] = useState({
    provider: '',
    vehicle_id: '',
    className: 'Economy',
    departure_time: `${tripData?.start_date || ''} 09:00`,
    arrival_time: `${tripData?.start_date || ''} 12:00`,
    price: '',
  });

  const mode = tripData?.transport_mode?.toLowerCase() || 'flight';
  const isCab = mode === 'car' || mode === 'taxi' || mode === 'cab';

  const onwardOptions = (options?.onward || []).filter(
    (o) => !o.type || o.type.toLowerCase() === mode || (isCab && o.type.toLowerCase() === 'car')
  );
  const returnOptions = (options?.return || []).filter(
    (o) => !o.type || o.type.toLowerCase() === mode
  );

  const getIxigoLink = (option, type) => {
    if (!tripData) return '#';
    const dateStrRaw = type === 'onward' ? tripData.start_date : (tripData.end_date || tripData.start_date);
    const dateObj = new Date(dateStrRaw || new Date());
    const dd = String(dateObj.getDate()).padStart(2, '0');
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const yyyy = dateObj.getFullYear();
    const dateStr = `${dd}${mm}${yyyy}`;
    const from = type === 'onward' ? tripData.from_location : tripData.destination;
    const to = type === 'onward' ? tripData.destination : tripData.from_location;
    if (option.type?.toLowerCase() === 'flight') {
      return `https://www.ixigo.com/search/result/flight/${encodeURIComponent(from)}/${encodeURIComponent(to)}/${dateStr}//1/0/0/economy`;
    }
    return `https://www.ixigo.com/search/result/train?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&date=${dateStr}`;
  };

  const handleManualAdd = (e) => {
    e.preventDefault();
    const unitPrice = parseFloat(manualTicket.price) || 0;
    if (!manualTicket.provider.trim() || unitPrice <= 0) {
      toast.error('Enter carrier/train name and valid per-person fare.');
      return;
    }
    const leg = {
      option_id: `manual_${activeTab}_${Date.now()}`,
      type: mode,
      provider: manualTicket.provider.trim(),
      vehicle_id: manualTicket.vehicle_id.trim() || 'CONFIRMED',
      class: manualTicket.className || 'Standard',
      from_location: activeTab === 'onward' ? tripData?.from_location : tripData?.destination,
      to_location: activeTab === 'onward' ? tripData?.destination : tripData?.from_location,
      departure_time: manualTicket.departure_time,
      arrival_time: manualTicket.arrival_time,
      duration: 'Direct',
      price: unitPrice,
      num_people: initialPeople,
      total_price: unitPrice * initialPeople,
      source: 'agency_confirmed_ticket',
    };
    setSelections((prev) => ({ ...prev, [activeTab]: leg }));
    setShowManual(false);
    toast.success(`${activeTab === 'onward' ? 'Onward' : 'Return'} confirmed ticket added!`);
    if (activeTab === 'onward') setActiveTab('return');
  };

  const handleFinalContinue = () => {
    if (!selections.onward) return;
    onSelect({
      onward: selections.onward,
      return: selections.return,
      cab_mode: null,
      agency_charge: 0,
      onward_pnr: onwardPnr.trim(),
      return_pnr: returnPnr.trim(),
    });
  };

  // ─── GROUND CAB FLOW (Live OSRM Distance + Agency/Self) ───
  if (isCab) {
    return (
      <div className="space-y-8 py-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
              OSRM Live Road Telemetry
            </span>
            <h2 className="font-display text-3xl font-bold text-[#1C2B23] mt-1">
              Ground Cab &amp; Fleet Arrangement
            </h2>
            {feedMeta?.message && (
              <p className="text-xs font-semibold text-[#5A6B5D] mt-1">{feedMeta.message}</p>
            )}
          </div>
        </div>

        {/* Live OSRM Tariff Tiers */}
        {onwardOptions.length > 0 && (
          <div className="space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
              Live Distance-Based Fleet Estimates (Click to populate Agency Cab)
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {onwardOptions.map((opt) => (
                <button
                  key={opt.option_id}
                  type="button"
                  onClick={() => {
                    setCabMode('agency');
                    setAgencyCabCharge(String(opt.price));
                    setCabProvider(opt.provider);
                    toast.info(`Loaded ${opt.provider} OSRM estimate (₹${opt.price.toLocaleString()})`);
                  }}
                  className={`neu-clay rounded-2xl p-5 text-left border-2 transition-all ${
                    cabProvider === opt.provider && cabMode === 'agency'
                      ? 'border-[#D96C4A]'
                      : 'border-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <Car className="w-5 h-5 text-[#D96C4A]" />
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-[#7BA4A8]/15 text-[#1C2B23] font-bold">
                      {opt.seats_hint}
                    </span>
                  </div>
                  <p className="font-display font-bold text-base text-[#1C2B23]">{opt.provider}</p>
                  <p className="text-xs text-[#5A6B5D] mt-0.5">{opt.vehicle_id}</p>
                  <p className="font-display text-2xl font-bold text-[#D96C4A] mt-3">
                    ₹{(opt.price || 0).toLocaleString()}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Arrangement Choice */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <motion.div
            whileHover={{ y: -2 }}
            onClick={() => setCabMode('agency')}
            className={`neu-clay rounded-3xl p-7 cursor-pointer border-2 transition-all ${
              cabMode === 'agency' ? 'border-[#D96C4A]' : 'border-transparent'
            }`}
          >
            <div className="flex items-center gap-4 mb-5">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
                  cabMode === 'agency' ? 'bg-[#D96C4A] text-white' : 'bg-[#D96C4A]/12 text-[#D96C4A]'
                }`}
              >
                <Building2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-display font-bold text-xl text-[#1C2B23]">Agency Arranged Fleet</h3>
                <p className="text-xs text-[#5A6B5D]">Set contracted cab tariff, fleet count &amp; plate</p>
              </div>
            </div>

            {cabMode === 'agency' && (
              <div className="space-y-4 pt-2" onClick={(e) => e.stopPropagation()}>
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] block mb-1.5">
                    Total Cab Charge (₹) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={agencyCabCharge}
                    onChange={(e) => setAgencyCabCharge(e.target.value)}
                    placeholder="e.g. 8500"
                    className="neu-inset w-full h-12 px-4 rounded-xl font-mono font-bold text-base text-[#1C2B23] outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] block mb-1.5">
                      No. of Cabs
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={numCabs}
                      onChange={(e) => setNumCabs(e.target.value)}
                      className="neu-inset w-full h-12 px-4 rounded-xl font-mono font-bold text-sm text-[#1C2B23] outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] block mb-1.5">
                      Vehicle Reg. Plate
                    </label>
                    <input
                      type="text"
                      value={numberPlate}
                      onChange={(e) => setNumberPlate(e.target.value.toUpperCase())}
                      placeholder="MH 12 AB 1234"
                      className="neu-inset w-full h-12 px-4 rounded-xl font-mono font-bold text-sm text-[#1C2B23] outline-none"
                    />
                  </div>
                </div>
              </div>
            )}
          </motion.div>

          <motion.div
            whileHover={{ y: -2 }}
            onClick={() => setCabMode('self')}
            className={`neu-clay rounded-3xl p-7 cursor-pointer border-2 transition-all flex flex-col justify-between ${
              cabMode === 'self' ? 'border-[#7BA4A8]' : 'border-transparent'
            }`}
          >
            <div className="flex items-center gap-4">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
                  cabMode === 'self' ? 'bg-[#7BA4A8] text-white' : 'bg-[#7BA4A8]/15 text-[#7BA4A8]'
                }`}
              >
                <Car className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-display font-bold text-xl text-[#1C2B23]">Traveler Self-Arranged</h3>
                <p className="text-xs text-[#5A6B5D]">Traveler arranges own vehicle (₹0 transport billing)</p>
              </div>
            </div>
            {cabMode === 'self' && (
              <p className="text-xs font-semibold text-[#4A7C59] mt-6">
                ✓ Self-arranged mode active. Click confirm below to proceed to stays.
              </p>
            )}
          </motion.div>
        </div>

        {/* Single clean Confirm Button */}
        {cabMode === 'agency' && (
          <div className="flex justify-center pt-2">
            <Button
              onClick={() =>
                onSelect({
                  onward: {
                    option_id: 'cab_agency',
                    type: 'car',
                    cab_mode: 'agency',
                    price: Number(agencyCabCharge) || 0,
                    total_price: Number(agencyCabCharge) || 0,
                    provider: cabProvider,
                    vehicle_id: numberPlate || `${numCabs} Cab(s)`,
                    from_location: tripData?.from_location,
                    to_location: tripData?.destination,
                    departure_time: `${tripData?.start_date || ''} 07:00`,
                  },
                  return: null,
                  cab_mode: 'agency',
                  agency_charge: 0,
                  num_cabs: parseInt(numCabs, 10) || 1,
                  number_plate: numberPlate,
                })
              }
              disabled={!agencyCabCharge || Number(agencyCabCharge) <= 0}
              className="bg-[#D96C4A] hover:bg-[#C55B39] text-white rounded-full h-14 px-10 font-bold text-base shadow-lg shadow-[#D96C4A]/25"
            >
              Confirm Agency Cab &amp; Continue <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>
        )}

        {cabMode === 'self' && (
          <div className="flex justify-center pt-2">
            <Button
              onClick={() =>
                onSelect({
                  onward: {
                    option_id: 'cab_self',
                    type: 'car',
                    cab_mode: 'self',
                    price: 0,
                    total_price: 0,
                    provider: 'Self Arranged Transport',
                    vehicle_id: 'SELF',
                    from_location: tripData?.from_location,
                    to_location: tripData?.destination,
                  },
                  return: null,
                  cab_mode: 'self',
                  agency_charge: 0,
                  num_cabs: 0,
                  number_plate: '',
                })
              }
              className="bg-[#1C2B23] hover:bg-[#7BA4A8] text-white rounded-full h-14 px-10 font-bold text-base shadow-lg"
            >
              Continue Without Agency Cab <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>
        )}
      </div>
    );
  }

  // ─── FLIGHT / TRAIN LIVE LIST ───
  const activeList = activeTab === 'onward' ? onwardOptions : returnOptions;

  return (
    <div className="space-y-6 py-4 pb-24">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
            {feedMeta?.source || (mode === 'train' ? 'IRCTC Live Feed' : 'Sky-Scrapper Live Feed')}
          </span>
          <h2 className="font-display text-3xl font-bold text-[#1C2B23] mt-1">
            {mode === 'train' ? 'Rail Transit Options' : 'Flight Transit Options'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="terra-glass p-1.5 rounded-full flex items-center gap-1">
            {['onward', 'return'].map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`px-5 py-2 rounded-full text-xs font-bold uppercase tracking-wider transition-all ${
                  activeTab === tab ? 'bg-[#D96C4A] text-white shadow' : 'text-[#5A6B5D] hover:text-[#1C2B23]'
                }`}
              >
                {tab} {selections[tab] ? '✓' : ''}
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={() => setShowManual((v) => !v)}
            className="rounded-full h-10 px-4 text-xs font-bold neu-clay border-white"
          >
            <Plus className="w-3.5 h-3.5 mr-1.5" /> Add Confirmed Ticket
          </Button>
        </div>
      </div>

      {/* Live Feed Status Banner */}
      {feedMeta && feedMeta.status !== 'live' && (
        <div className="rounded-2xl bg-[#E6B861]/15 border border-[#E6B861]/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#1C2B23]">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-[#D96C4A] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Live Feed Notice ({feedMeta.status})</p>
              <p className="text-[#5A6B5D] mt-0.5">{feedMeta.message}</p>
            </div>
          </div>
          {onRetry && (
            <Button
              type="button"
              onClick={onRetry}
              disabled={retrying}
              size="sm"
              className="rounded-full bg-[#1C2B23] text-white text-xs shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${retrying ? 'animate-spin' : ''}`} />
              Retry Feed
            </Button>
          )}
        </div>
      )}

      {/* Manual Confirmed Ticket Drawer */}
      <AnimatePresence>
        {showManual && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={handleManualAdd}
            className="overflow-hidden boarding-pass rounded-3xl p-6 space-y-4"
          >
            <h4 className="font-display font-bold text-base text-[#1C2B23]">
              Enter Confirmed {activeTab === 'onward' ? 'Onward' : 'Return'} {mode === 'train' ? 'Train' : 'Flight'} Ticket
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                placeholder={mode === 'train' ? 'Train Name (e.g. Rajdhani Exp)' : 'Airline (e.g. IndiGo)'}
                value={manualTicket.provider}
                onChange={(e) => setManualTicket({ ...manualTicket, provider: e.target.value })}
                className="neu-inset h-11 px-4 rounded-xl text-xs font-semibold outline-none"
              />
              <input
                placeholder={mode === 'train' ? 'Train No (e.g. 12951)' : 'Flight No (e.g. 6E-204)'}
                value={manualTicket.vehicle_id}
                onChange={(e) => setManualTicket({ ...manualTicket, vehicle_id: e.target.value })}
                className="neu-inset h-11 px-4 rounded-xl font-mono text-xs font-bold outline-none"
              />
              <input
                required
                type="number"
                min="1"
                placeholder="Per-Person Fare (₹)"
                value={manualTicket.price}
                onChange={(e) => setManualTicket({ ...manualTicket, price: e.target.value })}
                className="neu-inset h-11 px-4 rounded-xl font-mono text-xs font-bold outline-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                placeholder="Departure (YYYY-MM-DD HH:MM)"
                value={manualTicket.departure_time}
                onChange={(e) => setManualTicket({ ...manualTicket, departure_time: e.target.value })}
                className="neu-inset h-11 px-4 rounded-xl font-mono text-xs outline-none"
              />
              <input
                placeholder="Arrival (YYYY-MM-DD HH:MM)"
                value={manualTicket.arrival_time}
                onChange={(e) => setManualTicket({ ...manualTicket, arrival_time: e.target.value })}
                className="neu-inset h-11 px-4 rounded-xl font-mono text-xs outline-none"
              />
              <Button type="submit" className="rounded-xl h-11 bg-[#D96C4A] hover:bg-[#C55B39] text-white font-bold text-xs">
                Attach {activeTab === 'onward' ? 'Onward' : 'Return'} Ticket
              </Button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Cards Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {activeList.map((option, index) => {
          const isSelected = selections[activeTab]?.option_id === option.option_id;
          const totalFare = Math.round((option.price || 0) * initialPeople);
          return (
            <motion.div
              key={option.option_id || index}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.04 }}
              className={`boarding-pass rounded-3xl overflow-hidden transition-all border-2 ${
                isSelected ? 'border-[#D96C4A]' : 'border-transparent'
              }`}
            >
              <div className="px-6 py-4 bg-[#EFECE4]/60 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {mode === 'train' ? (
                    <Train className="w-4 h-4 text-[#D96C4A] shrink-0" />
                  ) : (
                    <Plane className="w-4 h-4 text-[#D96C4A] shrink-0" />
                  )}
                  <span className="font-display font-bold text-sm text-[#1C2B23] truncate">
                    {option.provider}
                  </span>
                  <span className="font-mono text-[10px] px-2.5 py-0.5 rounded-full bg-white text-[#5A6B5D] font-bold">
                    {option.vehicle_id || 'N/A'}
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-[#7BA4A8]/15 text-[#1C2B23] text-[10px] font-bold uppercase">
                  {option.class || 'Standard'}
                </span>
              </div>

              <div className="p-6 space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="font-display text-xl font-bold text-[#1C2B23]">
                      {option.departure_time?.split(' ')[1] || option.departure_time || '08:00'}
                    </p>
                    <p className="text-xs font-semibold text-[#5A6B5D]">{option.from_location}</p>
                  </div>
                  <div className="flex-1 flex flex-col items-center px-2">
                    <span className="font-mono text-[10px] text-[#7BA4A8] font-bold mb-1">
                      {option.duration || 'Direct'}
                    </span>
                    <div className="w-full h-[2px] bg-[#E8E6E1] relative">
                      <ArrowRight className="w-3.5 h-3.5 text-[#D96C4A] absolute right-0 -top-[6px]" />
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-display text-xl font-bold text-[#1C2B23]">
                      {option.arrival_time?.split(' ')[1] || option.arrival_time || '11:00'}
                    </p>
                    <p className="text-xs font-semibold text-[#5A6B5D]">{option.to_location}</p>
                  </div>
                </div>

                <div className="boarding-divider" />

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                      {initialPeople} {initialPeople === 1 ? 'Traveler' : 'Travelers'}
                    </p>
                    <p className="font-display text-2xl font-bold text-[#1C2B23]">
                      ₹{totalFare.toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => window.open(getIxigoLink(option, activeTab), '_blank')}
                      className="rounded-full h-10 px-4 text-xs font-bold border-[#E8E6E1]"
                    >
                      Ixigo <ExternalLink className="w-3 h-3 ml-1" />
                    </Button>
                    <Button
                      type="button"
                      onClick={() => {
                        setSelections((prev) => ({
                          ...prev,
                          [activeTab]: { ...option, num_people: initialPeople, total_price: totalFare },
                        }));
                        if (activeTab === 'onward' && returnOptions.length > 0) {
                          setActiveTab('return');
                        }
                      }}
                      className={`rounded-full h-10 px-5 text-xs font-bold ${
                        isSelected
                          ? 'bg-[#4A7C59] text-white'
                          : 'bg-[#1C2B23] hover:bg-[#D96C4A] text-white'
                      }`}
                    >
                      {isSelected ? (
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Selected
                        </span>
                      ) : (
                        'Select'
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Empty state if neither live options nor manual selected yet */}
      {activeList.length === 0 && (
        <div className="neu-clay rounded-3xl p-10 text-center space-y-4">
          <p className="font-display font-bold text-lg text-[#1C2B23]">
            No {activeTab} {mode} results loaded from live feed
          </p>
          <p className="text-xs text-[#5A6B5D] max-w-md mx-auto">
            {activeTab === 'return' && selections.onward
              ? 'You can proceed with onward-only transit or add a return ticket manually.'
              : 'Add your confirmed carrier / IRCTC ticket details using "Add Confirmed Ticket" above.'}
          </p>
          <div className="flex justify-center gap-3">
            <Button
              type="button"
              onClick={() => setShowManual(true)}
              className="rounded-full bg-[#D96C4A] hover:bg-[#C55B39] text-white text-xs font-bold px-6"
            >
              <Plus className="w-3.5 h-3.5 mr-1.5" /> Enter Confirmed Ticket
            </Button>
          </div>
        </div>
      )}

      {/* Optional PNR attachment + Sticky Continue Bar */}
      {selections.onward && (
        <div className="boarding-pass rounded-3xl p-6 space-y-4 border-2 border-[#4A7C59]/30">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] block mb-1">
                Onward PNR / Booking Ref (Optional)
              </label>
              <input
                type="text"
                value={onwardPnr}
                onChange={(e) => setOnwardPnr(e.target.value.toUpperCase())}
                placeholder="e.g. 4215897412 or ABC123"
                className="neu-inset w-full h-11 px-4 rounded-xl font-mono text-xs font-bold outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] block mb-1">
                Return PNR / Booking Ref (Optional)
              </label>
              <input
                type="text"
                value={returnPnr}
                onChange={(e) => setReturnPnr(e.target.value.toUpperCase())}
                placeholder="e.g. 8812459901"
                className="neu-inset w-full h-11 px-4 rounded-xl font-mono text-xs font-bold outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
            <div className="text-xs space-y-0.5">
              <p className="font-bold text-[#1C2B23]">
                Onward: {selections.onward.provider} ({selections.onward.vehicle_id})
              </p>
              {selections.return && (
                <p className="text-[#5A6B5D]">
                  Return: {selections.return.provider} ({selections.return.vehicle_id})
                </p>
              )}
            </div>
            <Button
              type="button"
              onClick={handleFinalContinue}
              className="rounded-full bg-[#1C2B23] hover:bg-[#D96C4A] text-white h-12 px-8 font-bold text-sm"
            >
              Confirm Transit &amp; Select Stays <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default RealTransportSearch;
