import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Home,
  Star,
  MapPin,
  CheckCircle2,
  Wifi,
  Coffee,
  Car,
  Waves,
  Dumbbell,
  Utensils,
  Phone,
  Mail,
  ArrowRight,
  SortAsc,
  Plus,
  Trash2,
  ExternalLink,
  X,
} from 'lucide-react';
import { useUI } from '../context/UIContext';
import { Button } from './ui/button';
import { toast } from 'sonner';

const RealStaySearch = ({
  options = [],
  stayMeta,
  selectedStays = [],
  onAddStay,
  onRemoveStay,
  onContinue,
  tripData,
  numDays = 1,
}) => {
  const { setTaskbarSlid } = useUI();
  const numPeople = tripData?.num_people || 1;
  const bookedNights = selectedStays.reduce((acc, s) => acc + Number(s.nights || 0), 0);

  const [sortBy, setSortBy] = useState('name');
  const [expandedCard, setExpandedCard] = useState(null);
  const [bookingOverlay, setBookingOverlay] = useState(null);
  const [editNights, setEditNights] = useState(1);
  const [customNightPrice, setCustomNightPrice] = useState('');
  const [showCustomStayModal, setShowCustomStayModal] = useState(false);
  const [customStay, setCustomStay] = useState({
    name: '',
    location: tripData?.destination || '',
    price_per_night: '',
    nights: Math.max(1, numDays - bookedNights),
    contact_phone: '',
  });

  const getMMTLink = (option) => {
    if (!tripData) return '#';
    const checkinDate = new Date(tripData.start_date || new Date());
    const checkoutDate = new Date(tripData.end_date || checkinDate.getTime() + numDays * 86400000);
    const fmt = (d) =>
      `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    return `https://www.makemytrip.com/hotels/hotel-listing?checkin=${fmt(checkinDate)}&checkout=${fmt(checkoutDate)}&city=${encodeURIComponent(tripData.destination)}&hotelName=${encodeURIComponent(option.name)}`;
  };

  const sorted = [...options].sort((a, b) => {
    if (sortBy === 'price') return (a.price_per_night ?? 999999) - (b.price_per_night ?? 999999);
    if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
    return (a.name || '').localeCompare(b.name || '');
  });

  const getAmenityIcon = (amenity) => {
    const lower = (amenity || '').toLowerCase();
    if (lower.includes('wifi')) return <Wifi className="w-3 h-3" />;
    if (lower.includes('breakfast') || lower.includes('restaurant')) return <Coffee className="w-3 h-3" />;
    if (lower.includes('parking')) return <Car className="w-3 h-3" />;
    if (lower.includes('pool')) return <Waves className="w-3 h-3" />;
    if (lower.includes('gym')) return <Dumbbell className="w-3 h-3" />;
    if (lower.includes('dining')) return <Utensils className="w-3 h-3" />;
    return <CheckCircle2 className="w-3 h-3" />;
  };

  const openBookingModal = (option) => {
    const defaultNights = Math.max(1, Math.min(numDays, numDays - bookedNights || 1));
    setEditNights(defaultNights);
    setCustomNightPrice(option.price_per_night != null ? String(option.price_per_night) : '');
    setBookingOverlay(option);
    setTaskbarSlid(true);
  };

  const closeBookingModal = () => {
    setBookingOverlay(null);
    setTaskbarSlid(false);
  };

  const handleConfirmStay = () => {
    if (!bookingOverlay) return;
    const rate = parseFloat(customNightPrice);
    if (Number.isNaN(rate) || rate < 0) {
      toast.error('Please enter the contracted nightly rate (₹).');
      return;
    }
    if (bookedNights + editNights > numDays) {
      toast.error(`Cannot exceed ${numDays} trip days (currently ${bookedNights} nights allocated).`);
      return;
    }
    onAddStay({
      ...bookingOverlay,
      price_per_night: rate,
      nights: editNights,
      price: Math.round(rate * editNights),
    });
    closeBookingModal();
  };

  const handleAddCustomStay = (e) => {
    e.preventDefault();
    const rate = parseFloat(customStay.price_per_night) || 0;
    const nights = parseInt(customStay.nights, 10) || 1;
    if (!customStay.name.trim() || rate <= 0) {
      toast.error('Enter stay name and valid nightly tariff.');
      return;
    }
    if (bookedNights + nights > numDays) {
      toast.error(`Exceeds ${numDays} total trip days.`);
      return;
    }
    onAddStay({
      option_id: `custom_stay_${Date.now()}`,
      name: customStay.name.trim(),
      location: customStay.location.trim() || tripData?.destination,
      contact_phone: customStay.contact_phone.trim() || null,
      price_per_night: rate,
      nights,
      price: Math.round(rate * nights),
      amenities: ['Contracted Property'],
      source: 'agency_contracted',
    });
    setShowCustomStayModal(false);
    setTaskbarSlid(false);
  };

  return (
    <div className="space-y-8 py-4">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
            {stayMeta?.source === 'rapidapi_booking_live'
              ? 'Booking.com Live Properties'
              : 'OpenStreetMap Live Property Directory'}
          </span>
          <h2 className="font-display text-3xl font-bold text-[#1C2B23] mt-1">
            Stays in {tripData?.destination}
          </h2>
          {stayMeta?.message && <p className="text-xs text-[#5A6B5D] mt-1">{stayMeta.message}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'name', label: 'Name' },
            { id: 'price', label: 'Price' },
            { id: 'rating', label: 'Rating' },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSortBy(s.id)}
              className={`px-4 py-2 rounded-full text-xs font-bold transition-all inline-flex items-center gap-1.5 ${
                sortBy === s.id
                  ? 'bg-[#D96C4A] text-white shadow'
                  : 'neu-clay text-[#5A6B5D] hover:text-[#1C2B23]'
              }`}
            >
              <SortAsc className="w-3.5 h-3.5" /> {s.label}
            </button>
          ))}

          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setShowCustomStayModal(true);
              setTaskbarSlid(true);
            }}
            className="rounded-full h-9 px-4 text-xs font-bold neu-clay border-white"
          >
            <Plus className="w-3.5 h-3.5 mr-1" /> Add Contracted Stay
          </Button>
        </div>
      </div>

      {/* Selected Stays Allocation Strip */}
      {selectedStays.length > 0 && (
        <div className="boarding-pass rounded-3xl p-6 space-y-4 border-2 border-[#4A7C59]/30">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#4A7C59]">
                Selected Stays ({bookedNights} / {numDays} Trip Days Covered)
              </p>
              <h3 className="font-display text-xl font-bold text-[#1C2B23]">Stay Allocation</h3>
            </div>
            <Button
              type="button"
              onClick={onContinue}
              className="rounded-full bg-[#1C2B23] hover:bg-[#D96C4A] text-white h-12 px-8 font-bold text-sm"
            >
              Confirm Stays &amp; View AI Itinerary <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {selectedStays.map((s, idx) => (
              <div
                key={`${s.option_id}_${idx}`}
                className="neu-inset rounded-2xl p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-display font-bold text-sm text-[#1C2B23] truncate">{s.name}</p>
                  <p className="font-mono text-xs text-[#5A6B5D]">
                    {s.nights} night(s) • ₹{(s.price || 0).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveStay(idx)}
                  className="p-2 rounded-full text-[#C94A4A] hover:bg-[#C94A4A]/10 transition-colors"
                  title="Remove stay"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Property Cards */}
      <div className="space-y-4">
        {sorted.map((option, index) => {
          const price = option.price_per_night;
          const isExpanded = expandedCard === index;
          const amenities = option.amenities || [];

          return (
            <motion.div
              key={option.option_id || index}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.04 }}
              className="boarding-pass rounded-3xl overflow-hidden"
            >
              <div className="flex flex-col md:flex-row">
                <div className="md:w-44 bg-[#EFECE4]/70 flex flex-col items-center justify-center p-6 shrink-0 gap-2">
                  <div className="w-14 h-14 rounded-2xl neu-clay flex items-center justify-center text-[#D96C4A]">
                    <Home className="w-7 h-7" />
                  </div>
                  <span className="font-mono text-[9px] uppercase tracking-wider text-[#5A6B5D] text-center">
                    {option.source === 'rapidapi_booking_live' ? 'Booking Live' : 'OSM Verified'}
                  </span>
                </div>

                <div className="flex-1 p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-xl font-bold text-[#1C2B23]">{option.name}</h3>
                      <p className="text-xs text-[#5A6B5D] flex items-center gap-1.5 mt-1">
                        <MapPin className="w-3.5 h-3.5 text-[#D96C4A] shrink-0" />
                        <span>{option.location || tripData?.destination}</span>
                      </p>
                    </div>
                    {option.rating != null && (
                      <div className="flex items-center gap-1 px-3 py-1 rounded-full bg-[#E6B861]/15 text-[#1C2B23] text-xs font-bold">
                        <Star className="w-3.5 h-3.5 fill-[#E6B861] text-[#E6B861]" />
                        <span>{option.rating}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 mt-4">
                    {amenities.slice(0, isExpanded ? amenities.length : 5).map((am, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full sage-glass text-[11px] font-semibold text-[#1C2B23]"
                      >
                        {getAmenityIcon(am)} {am}
                      </span>
                    ))}
                  </div>

                  {(option.contact_phone || option.contact_email || option.website) && (
                    <div className="flex flex-wrap gap-4 mt-4 text-xs text-[#5A6B5D]">
                      {option.contact_phone && (
                        <span className="inline-flex items-center gap-1.5 font-mono">
                          <Phone className="w-3.5 h-3.5 text-[#7BA4A8]" /> {option.contact_phone}
                        </span>
                      )}
                      {option.contact_email && (
                        <span className="inline-flex items-center gap-1.5">
                          <Mail className="w-3.5 h-3.5 text-[#7BA4A8]" /> {option.contact_email}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="md:w-60 p-6 bg-[#EFECE4]/40 flex flex-col justify-between gap-4 border-t md:border-t-0 md:border-l border-[#E8E6E1]">
                  <div className="text-left md:text-right">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                      Nightly Tariff
                    </p>
                    {price != null ? (
                      <p className="font-display text-2xl font-bold text-[#1C2B23] mt-0.5">
                        ₹{Number(price).toLocaleString()}
                      </p>
                    ) : (
                      <p className="text-xs font-bold text-[#D96C4A] mt-1">
                        Set Contracted Rate
                      </p>
                    )}
                    <p className="text-[11px] text-[#5A6B5D] mt-0.5">{numPeople} Pax capacity</p>
                  </div>

                  <div className="flex flex-col gap-2">
                    <Button
                      type="button"
                      onClick={() => openBookingModal(option)}
                      className="w-full rounded-full h-11 bg-[#1C2B23] hover:bg-[#D96C4A] text-white font-bold text-xs"
                    >
                      Select Stay <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => window.open(getMMTLink(option), '_blank')}
                      className="w-full rounded-full h-10 border-[#E8E6E1] text-xs font-bold text-[#5A6B5D]"
                    >
                      Check Live MMT <ExternalLink className="w-3 h-3 ml-1" />
                    </Button>
                  </div>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      {options.length === 0 && (
        <div className="neu-clay rounded-3xl p-10 text-center space-y-3">
          <Home className="w-10 h-10 text-[#D96C4A] mx-auto" />
          <p className="font-display font-bold text-lg text-[#1C2B23]">No Properties Found Automatically</p>
          <p className="text-xs text-[#5A6B5D]">Use "Add Contracted Stay" above to record your hotel reservation.</p>
        </div>
      )}

      {/* Booking Overlay Modal */}
      <AnimatePresence>
        {bookingOverlay && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1C2B23]/60 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.94, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94, y: 16 }}
              className="boarding-pass rounded-[2.2rem] w-full max-w-md p-8 relative space-y-6"
            >
              <button
                type="button"
                onClick={closeBookingModal}
                className="absolute top-6 right-6 w-9 h-9 rounded-full neu-inset flex items-center justify-center text-[#1C2B23]"
              >
                <X className="w-4 h-4" />
              </button>

              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
                  Allocate Accommodation
                </span>
                <h3 className="font-display text-2xl font-bold text-[#1C2B23] mt-1 pr-8">
                  {bookingOverlay.name}
                </h3>
                <p className="text-xs text-[#5A6B5D] mt-1">{bookingOverlay.location}</p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B5D] block mb-1.5">
                    Nightly Room Tariff (₹) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Enter nightly tariff in INR"
                    value={customNightPrice}
                    onChange={(e) => setCustomNightPrice(e.target.value)}
                    className="neu-inset w-full h-12 px-4 rounded-xl font-mono font-bold text-base text-[#1C2B23] outline-none"
                  />
                </div>

                <div className="neu-inset rounded-2xl p-4 flex items-center justify-between">
                  <span className="text-xs font-bold text-[#1C2B23]">Nights (Max {Math.max(1, numDays - bookedNights)})</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setEditNights((n) => Math.max(1, n - 1))}
                      className="w-8 h-8 rounded-full bg-white font-bold shadow"
                    >
                      -
                    </button>
                    <span className="font-mono font-bold text-base w-6 text-center">{editNights}</span>
                    <button
                      type="button"
                      onClick={() => setEditNights((n) => Math.min(Math.max(1, numDays - bookedNights), n + 1))}
                      className="w-8 h-8 rounded-full bg-white font-bold shadow"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[#E8E6E1]">
                  <span className="text-xs font-bold text-[#5A6B5D]">Subtotal</span>
                  <span className="font-display text-2xl font-bold text-[#D96C4A]">
                    ₹{Math.round((parseFloat(customNightPrice) || 0) * editNights).toLocaleString()}
                  </span>
                </div>
              </div>

              <Button
                type="button"
                onClick={handleConfirmStay}
                className="w-full h-13 py-3.5 rounded-full bg-[#1C2B23] hover:bg-[#D96C4A] text-white font-bold text-sm"
              >
                Add Stay to Manifest
              </Button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Custom Contracted Stay Modal */}
      <AnimatePresence>
        {showCustomStayModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1C2B23]/60 backdrop-blur-md"
          >
            <motion.form
              initial={{ scale: 0.94, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94, y: 16 }}
              onSubmit={handleAddCustomStay}
              className="boarding-pass rounded-[2.2rem] w-full max-w-md p-8 relative space-y-4"
            >
              <button
                type="button"
                onClick={() => {
                  setShowCustomStayModal(false);
                  setTaskbarSlid(false);
                }}
                className="absolute top-6 right-6 w-9 h-9 rounded-full neu-inset flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
              <h3 className="font-display text-2xl font-bold text-[#1C2B23]">Add Contracted Stay</h3>
              <input
                required
                placeholder="Hotel / Resort Name"
                value={customStay.name}
                onChange={(e) => setCustomStay({ ...customStay, name: e.target.value })}
                className="neu-inset w-full h-12 px-4 rounded-xl text-sm font-semibold outline-none"
              />
              <input
                placeholder="Address / Area"
                value={customStay.location}
                onChange={(e) => setCustomStay({ ...customStay, location: e.target.value })}
                className="neu-inset w-full h-12 px-4 rounded-xl text-sm outline-none"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  type="number"
                  min="1"
                  placeholder="Tariff/Night (₹)"
                  value={customStay.price_per_night}
                  onChange={(e) => setCustomStay({ ...customStay, price_per_night: e.target.value })}
                  className="neu-inset w-full h-12 px-4 rounded-xl font-mono text-sm font-bold outline-none"
                />
                <input
                  required
                  type="number"
                  min="1"
                  max={Math.max(1, numDays - bookedNights)}
                  placeholder="Nights"
                  value={customStay.nights}
                  onChange={(e) => setCustomStay({ ...customStay, nights: e.target.value })}
                  className="neu-inset w-full h-12 px-4 rounded-xl font-mono text-sm font-bold outline-none"
                />
              </div>
              <Button type="submit" className="w-full h-12 rounded-full bg-[#D96C4A] text-white font-bold">
                Save Contracted Stay
              </Button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default RealStaySearch;
