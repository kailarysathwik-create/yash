import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger, DialogDescription } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  Plane,
  Train,
  Car,
  Navigation,
  Sparkles,
  LoaderCircle,
  ArrowRight,
  CreditCard,
  TrendingUp,
  CheckCircle2,
  Clock,
  Globe,
  MapPin,
} from 'lucide-react';
import { tripAPI } from '../api/tripAPI';
import { indiaData } from '../utils/indiaData';
import { PNRLiveLookup } from '../components/TerraElements';

const Dashboard = () => {
  const navigate = useNavigate();
  const [showDialog, setShowDialog] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [user, setUser] = useState(null);
  const [trips, setTrips] = useState([]);
  const [gatewayStatus, setGatewayStatus] = useState(null);
  const [masterData, setMasterData] = useState({ agencies: [], stats: {} });

  // City selection mode inside Mission Initializer: 'india' | 'global'
  const [cityMode, setCityMode] = useState('india');
  const [originSuggestions, setOriginSuggestions] = useState([]);
  const [destSuggestions, setDestSuggestions] = useState([]);

  const isMaster = Boolean(user?.is_master);

  useEffect(() => {
    const init = async () => {
      try {
        const u = await tripAPI.auth.getMe();
        setUser(u);
        if (u?.is_master) {
          const mData = await tripAPI.getMasterDashboard();
          setMasterData(mData);
        } else {
          const [tripsList, gw] = await Promise.allSettled([
            tripAPI.getTrips(),
            tripAPI.getPaymentGatewayStatus(),
          ]);
          if (tripsList.status === 'fulfilled' && Array.isArray(tripsList.value)) {
            setTrips(tripsList.value);
          }
          if (gw.status === 'fulfilled') {
            setGatewayStatus(gw.value);
          }
        }
      } catch (err) {
        console.error('Dashboard load error:', err);
      } finally {
        setLoading(false);
      }
    };
    init();
  }, []);

  const [formData, setFormData] = useState({
    from_state: '',
    from_location: '',
    dest_state: '',
    destination: '',
    num_people: 2,
    budget: '',
    num_days: 3,
    transport_mode: 'flight',
    start_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    places_to_cover: '',
    preferences: '',
  });

  const states = Object.keys(indiaData).sort();

  const handleGlobalSearch = async (query, target) => {
    if (target === 'origin') {
      setFormData((f) => ({ ...f, from_location: query }));
    } else {
      setFormData((f) => ({ ...f, destination: query }));
    }
    if (query.trim().length < 2) {
      target === 'origin' ? setOriginSuggestions([]) : setDestSuggestions([]);
      return;
    }
    try {
      const cities = await tripAPI.searchCities(query);
      target === 'origin' ? setOriginSuggestions(cities) : setDestSuggestions(cities);
    } catch {
      // ignore autocomplete network error
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.from_location.trim() || !formData.destination.trim()) {
      toast.error('Please select both origin and destination.');
      return;
    }
    setCreating(true);
    try {
      const { from_state, dest_state, ...restData } = formData;
      const payload = {
        ...restData,
        num_people: parseInt(formData.num_people, 10) || 1,
        num_days: parseInt(formData.num_days, 10) || 1,
        budget: formData.budget ? parseFloat(formData.budget) : null,
      };
      const result = await tripAPI.createTrip(payload);
      toast.success('Mission initialized with live weather & route telemetry!');
      setShowDialog(false);
      navigate(`/trip/${result.trip_id}`);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to create trip mission');
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F5F0]">
        <LoaderCircle className="w-10 h-10 text-[#D96C4A] animate-spin" />
      </div>
    );
  }

  // Real-time computed stats from fetched Supabase trips
  const totalMissions = trips.length;
  const completedMissions = trips.filter((t) => t.status === 'completed').length;
  const activeDrafts = trips.filter((t) => t.status !== 'completed');
  const totalRevenue = trips
    .filter((t) => t.status === 'completed')
    .reduce((acc, t) => acc + Number(t.total_amount || 0), 0);

  return (
    <div
      className={`min-h-screen pb-32 transition-colors duration-700 ${
        isMaster ? 'bg-[#0F1813] text-white' : 'text-[#1C2B23]'
      }`}
    >
      <main className="max-w-7xl mx-auto px-6 py-12 md:py-16">
        {isMaster ? (
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-[#D96C4A]">
                Master Overwatch Command
              </span>
              <h1 className="font-display text-4xl md:text-5xl font-bold mt-2">
                Global Agency Network
              </h1>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="obsidian-glass rounded-3xl p-7">
                <p className="text-[11px] font-bold uppercase tracking-widest text-[#7BA4A8] mb-2">
                  Registered Agencies
                </p>
                <p className="font-display text-4xl font-bold">{masterData.agencies?.length || 0}</p>
              </div>
              <div className="obsidian-glass rounded-3xl p-7">
                <p className="text-[11px] font-bold uppercase tracking-widest text-[#E6B861] mb-2">
                  Total Missions
                </p>
                <p className="font-display text-4xl font-bold">
                  {Object.values(masterData.stats || {}).reduce((acc, s) => acc + (s.total || 0), 0)}
                </p>
              </div>
              <div className="obsidian-glass rounded-3xl p-7">
                <p className="text-[11px] font-bold uppercase tracking-widest text-[#4A7C59] mb-2">
                  Settled Operations
                </p>
                <p className="font-display text-4xl font-bold text-[#4A7C59]">
                  {Object.values(masterData.stats || {}).reduce((acc, s) => acc + (s.completed || 0), 0)}
                </p>
              </div>
            </div>

            <div className="obsidian-glass rounded-3xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-white/10 text-[11px] uppercase tracking-wider text-white/50">
                    <tr>
                      <th className="p-6">Agency</th>
                      <th className="p-6">Mobile &amp; Gateway</th>
                      <th className="p-6">Missions / Revenue</th>
                      <th className="p-6 text-right">Access Control</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10 text-sm">
                    {masterData.agencies?.map((agency) => {
                      const st = masterData.stats?.[agency.user_id] || { total: 0, completed: 0, revenue: 0 };
                      return (
                        <tr key={agency.user_id} className="hover:bg-white/[0.03] transition-colors">
                          <td className="p-6">
                            <p className="font-bold text-white">{agency.organization || agency.name}</p>
                            <p className="text-xs text-white/50">{agency.email}</p>
                          </td>
                          <td className="p-6">
                            <p className="font-mono text-xs text-white/80">{agency.phone || 'Not linked'}</p>
                            <p className="text-[11px] uppercase text-[#7BA4A8]">{agency.payment_gateway || 'cashfree'}</p>
                          </td>
                          <td className="p-6 font-mono text-xs">
                            <span>{st.total} Total</span> •{' '}
                            <span className="text-[#4A7C59]">{st.completed} Settled</span> •{' '}
                            <span className="text-[#E6B861]">₹{Math.round(st.revenue || 0).toLocaleString()}</span>
                          </td>
                          <td className="p-6 text-right">
                            <Button
                              onClick={async () => {
                                const res = await tripAPI.toggleAgency(agency.user_id);
                                toast.success(`Agency ${res.is_active ? 'Authorized' : 'Revoked'}`);
                                const newData = await tripAPI.getMasterDashboard();
                                setMasterData(newData);
                              }}
                              className={`rounded-full px-5 h-10 text-xs font-bold ${
                                agency.is_active !== false
                                  ? 'bg-[#C94A4A] hover:bg-[#a83838] text-white'
                                  : 'bg-[#4A7C59] hover:bg-[#3c6749] text-white'
                              }`}
                            >
                              {agency.is_active !== false ? 'Revoke' : 'Restore'}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        ) : (
          <div className="space-y-12">
            {/* Top Editorial Hero Banner */}
            <motion.section
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
              className="boarding-pass rounded-[2.5rem] p-8 md:p-12 overflow-hidden"
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-8">
                <div className="space-y-4 max-w-2xl">
                  <div className="inline-flex flex-wrap items-center gap-2.5">
                    <span className="px-3.5 py-1.5 rounded-full sage-glass text-[11px] font-bold uppercase tracking-[0.2em] text-[#1C2B23] inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#D96C4A]" />
                      {user?.organization || 'Y.A.S.H Agency Hub'}
                    </span>
                    {gatewayStatus && (
                      <span className="px-3.5 py-1.5 rounded-full bg-[#4A7C59]/12 text-[11px] font-bold text-[#4A7C59] inline-flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5" />
                        {gatewayStatus.provider?.toUpperCase()} ({gatewayStatus.env}) • {gatewayStatus.mobile || 'Unlinked'}
                      </span>
                    )}
                  </div>

                  <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-[#1C2B23] leading-[1.08]">
                    Orchestrate every <span className="text-[#D96C4A]">Yatra &amp; Stay</span> in real time.
                  </h1>
                  <p className="text-sm sm:text-base text-[#5A6B5D] leading-relaxed max-w-xl">
                    Live OSRM road distances, Open-Meteo forecasts, OpenStreetMap stays, Groq AI itineraries, and mobile-linked Cashfree/PhonePe settlements.
                  </p>
                </div>

                <div className="shrink-0">
                  <Dialog open={showDialog} onOpenChange={setShowDialog}>
                    <DialogTrigger asChild>
                      <Button className="bg-[#D96C4A] hover:bg-[#C55B39] text-white rounded-full h-16 px-9 text-lg font-bold shadow-xl shadow-[#D96C4A]/25 hover:scale-[1.02] transition-all group">
                        <Navigation className="w-5 h-5 mr-2.5 group-hover:rotate-12 transition-transform" />
                        Create New Trip
                      </Button>
                    </DialogTrigger>

                    <DialogContent className="bg-[#F7F5F0]/95 backdrop-blur-2xl border border-white rounded-[2.5rem] p-7 sm:p-10 max-w-3xl max-h-[90vh] overflow-y-auto shadow-2xl">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pr-6">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
                            Live Route Initializer
                          </span>
                          <DialogTitle className="font-display text-3xl font-bold text-[#1C2B23] mt-1">
                            New Travel Blueprint
                          </DialogTitle>
                        </div>

                        <div className="inline-flex rounded-full neu-inset p-1 text-xs font-bold self-start">
                          <button
                            type="button"
                            onClick={() => setCityMode('india')}
                            className={`px-3.5 py-1.5 rounded-full transition-all ${
                              cityMode === 'india' ? 'bg-[#1C2B23] text-white' : 'text-[#5A6B5D]'
                            }`}
                          >
                            India Directory
                          </button>
                          <button
                            type="button"
                            onClick={() => setCityMode('global')}
                            className={`px-3.5 py-1.5 rounded-full transition-all inline-flex items-center gap-1 ${
                              cityMode === 'global' ? 'bg-[#D96C4A] text-white' : 'text-[#5A6B5D]'
                            }`}
                          >
                            <Globe className="w-3 h-3" /> Global Live
                          </button>
                        </div>
                      </div>

                      <DialogDescription className="sr-only">
                        Enter trip origin, destination, travelers, duration, and transit mode.
                      </DialogDescription>

                      <form onSubmit={handleSubmit} className="space-y-6">
                        {cityMode === 'india' ? (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                                  Origin State *
                                </Label>
                                <select
                                  value={formData.from_state}
                                  onChange={(e) =>
                                    setFormData({ ...formData, from_state: e.target.value, from_location: '' })
                                  }
                                  className="neu-inset h-12 px-4 font-semibold text-sm w-full rounded-xl outline-none"
                                  required
                                >
                                  <option value="">Select State</option>
                                  {states.map((s) => (
                                    <option key={s} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                                  Origin City *
                                </Label>
                                <select
                                  value={formData.from_location}
                                  onChange={(e) => setFormData({ ...formData, from_location: e.target.value })}
                                  className="neu-inset h-12 px-4 font-semibold text-sm w-full rounded-xl outline-none disabled:opacity-40"
                                  disabled={!formData.from_state}
                                  required
                                >
                                  <option value="">Select City</option>
                                  {formData.from_state &&
                                    indiaData[formData.from_state].map((c) => (
                                      <option key={c} value={c}>
                                        {c}
                                      </option>
                                    ))}
                                </select>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                                  Destination State *
                                </Label>
                                <select
                                  value={formData.dest_state}
                                  onChange={(e) =>
                                    setFormData({ ...formData, dest_state: e.target.value, destination: '' })
                                  }
                                  className="neu-inset h-12 px-4 font-semibold text-sm w-full rounded-xl outline-none"
                                  required
                                >
                                  <option value="">Select State</option>
                                  {states.map((s) => (
                                    <option key={s} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                                  Destination City *
                                </Label>
                                <select
                                  value={formData.destination}
                                  onChange={(e) => setFormData({ ...formData, destination: e.target.value })}
                                  className="neu-inset h-12 px-4 font-semibold text-sm w-full rounded-xl outline-none disabled:opacity-40"
                                  disabled={!formData.dest_state}
                                  required
                                >
                                  <option value="">Select City</option>
                                  {formData.dest_state &&
                                    indiaData[formData.dest_state].map((c) => (
                                      <option key={c} value={c}>
                                        {c}
                                      </option>
                                    ))}
                                </select>
                              </div>
                            </div>
                          </>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1.5 relative">
                              <Label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                                Origin City (Live Nominatim Search) *
                              </Label>
                              <Input
                                value={formData.from_location}
                                onChange={(e) => handleGlobalSearch(e.target.value, 'origin')}
                                placeholder="Type any city globally..."
                                className="neu-inset h-12 px-4 rounded-xl border-none"
                                required
                              />
                              {originSuggestions.length > 0 && (
                                <div className="absolute z-50 left-0 right-0 mt-1 bg-white rounded-xl shadow-xl border border-[#E8E6E1] max-h-44 overflow-y-auto">
                                  {originSuggestions.map((c, idx) => (
                                    <button
                                      key={idx}
                                      type="button"
                                      onClick={() => {
                                        setFormData({ ...formData, from_location: c.city });
                                        setOriginSuggestions([]);
                                      }}
                                      className="w-full text-left px-3 py-2 text-xs hover:bg-[#F7F5F0] flex items-center gap-2"
                                    >
                                      <MapPin className="w-3.5 h-3.5 text-[#7BA4A8] shrink-0" />
                                      <span className="truncate font-semibold">{c.city}</span>
                                      <span className="text-[#5A6B5D] truncate">{c.state || c.country}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>

                            <div className="space-y-1.5 relative">
                              <Label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                                Destination City (Live Nominatim Search) *
                              </Label>
                              <Input
                                value={formData.destination}
                                onChange={(e) => handleGlobalSearch(e.target.value, 'destination')}
                                placeholder="Type destination city..."
                                className="neu-inset h-12 px-4 rounded-xl border-none"
                                required
                              />
                              {destSuggestions.length > 0 && (
                                <div className="absolute z-50 left-0 right-0 mt-1 bg-white rounded-xl shadow-xl border border-[#E8E6E1] max-h-44 overflow-y-auto">
                                  {destSuggestions.map((c, idx) => (
                                    <button
                                      key={idx}
                                      type="button"
                                      onClick={() => {
                                        setFormData({ ...formData, destination: c.city });
                                        setDestSuggestions([]);
                                      }}
                                      className="w-full text-left px-3 py-2 text-xs hover:bg-[#F7F5F0] flex items-center gap-2"
                                    >
                                      <MapPin className="w-3.5 h-3.5 text-[#D96C4A] shrink-0" />
                                      <span className="truncate font-semibold">{c.city}</span>
                                      <span className="text-[#5A6B5D] truncate">{c.state || c.country}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-3 gap-4">
                          <div className="space-y-1.5">
                            <Label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                              Travelers
                            </Label>
                            <Input
                              type="number"
                              min="1"
                              value={formData.num_people}
                              onChange={(e) => setFormData({ ...formData, num_people: e.target.value })}
                              className="neu-inset h-12 text-center font-bold border-none rounded-xl"
                              required
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                              Days
                            </Label>
                            <Input
                              type="number"
                              min="1"
                              max="20"
                              value={formData.num_days}
                              onChange={(e) => setFormData({ ...formData, num_days: e.target.value })}
                              className="neu-inset h-12 text-center font-bold border-none rounded-xl"
                              required
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                              Budget (₹)
                            </Label>
                            <Input
                              type="number"
                              value={formData.budget}
                              onChange={(e) => setFormData({ ...formData, budget: e.target.value })}
                              className="neu-inset h-12 text-center font-bold border-none rounded-xl"
                              placeholder="Optional"
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <Label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                            Transit Mode
                          </Label>
                          <div className="grid grid-cols-3 gap-3">
                            {[
                              { id: 'flight', label: 'Flight', Icon: Plane },
                              { id: 'train', label: 'Train', Icon: Train },
                              { id: 'car', label: 'Ground Cab', Icon: Car },
                            ].map(({ id, label, Icon }) => {
                              const active = formData.transport_mode === id;
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  onClick={() => setFormData({ ...formData, transport_mode: id })}
                                  className={`flex flex-col items-center gap-2 p-4 rounded-2xl border-2 transition-all ${
                                    active
                                      ? 'neu-clay border-[#D96C4A] text-[#1C2B23]'
                                      : 'bg-[#EFECE4]/60 border-transparent text-[#5A6B5D]'
                                  }`}
                                >
                                  <Icon className={`w-6 h-6 ${active ? 'text-[#D96C4A]' : ''}`} />
                                  <span className="text-xs font-bold">{label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <Label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                              Departure Date *
                            </Label>
                            <Input
                              type="date"
                              value={formData.start_date}
                              onChange={(e) => setFormData({ ...formData, start_date: e.target.value })}
                              className="neu-inset h-12 px-4 font-semibold border-none rounded-xl"
                              required
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-[11px] font-bold uppercase tracking-wider text-[#5A6B5D]">
                              Must-Cover Stops
                            </Label>
                            <Input
                              value={formData.places_to_cover}
                              onChange={(e) => setFormData({ ...formData, places_to_cover: e.target.value })}
                              className="neu-inset h-12 px-4 font-semibold border-none rounded-xl"
                              placeholder="e.g. Old Fort, Sunset Point"
                            />
                          </div>
                        </div>

                        <Button
                          type="submit"
                          disabled={creating}
                          className="w-full bg-[#1C2B23] hover:bg-[#D96C4A] text-white rounded-full h-14 font-bold text-base shadow-xl"
                        >
                          {creating ? 'Synchronizing Route & Weather...' : 'Launch Live Planner'}
                        </Button>
                      </form>
                    </DialogContent>
                  </Dialog>
                </div>
              </div>
            </motion.section>

            {/* Live Agency KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
              <div className="neu-clay rounded-3xl p-6">
                <div className="flex items-center justify-between text-[#7BA4A8] mb-3">
                  <span className="text-[10px] font-bold uppercase tracking-[0.2em]">Total Missions</span>
                  <Navigation className="w-4 h-4" />
                </div>
                <p className="font-display text-3xl font-bold text-[#1C2B23]">{totalMissions}</p>
                <p className="text-xs text-[#5A6B5D] mt-1">Synced in Supabase</p>
              </div>

              <div className="neu-clay rounded-3xl p-6">
                <div className="flex items-center justify-between text-[#4A7C59] mb-3">
                  <span className="text-[10px] font-bold uppercase tracking-[0.2em]">Settled</span>
                  <CheckCircle2 className="w-4 h-4" />
                </div>
                <p className="font-display text-3xl font-bold text-[#1C2B23]">{completedMissions}</p>
                <p className="text-xs text-[#5A6B5D] mt-1">Payment verified trips</p>
              </div>

              <div className="neu-clay rounded-3xl p-6">
                <div className="flex items-center justify-between text-[#D96C4A] mb-3">
                  <span className="text-[10px] font-bold uppercase tracking-[0.2em]">Active Drafts</span>
                  <Clock className="w-4 h-4" />
                </div>
                <p className="font-display text-3xl font-bold text-[#1C2B23]">{activeDrafts.length}</p>
                <p className="text-xs text-[#5A6B5D] mt-1">Ready to resume</p>
              </div>

              <div className="neu-clay rounded-3xl p-6">
                <div className="flex items-center justify-between text-[#E6B861] mb-3">
                  <span className="text-[10px] font-bold uppercase tracking-[0.2em]">Volume Settled</span>
                  <TrendingUp className="w-4 h-4" />
                </div>
                <p className="font-display text-3xl font-bold text-[#1C2B23]">
                  ₹{Math.round(totalRevenue).toLocaleString()}
                </p>
                <p className="text-xs text-[#5A6B5D] mt-1">Verified collections</p>
              </div>
            </div>

            {/* Active Drafts & Live IRCTC PNR Lookup */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-7 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-2xl font-bold text-[#1C2B23]">Recent Active Missions</h2>
                  <button
                    type="button"
                    onClick={() => navigate('/history')}
                    className="text-xs font-bold text-[#D96C4A] hover:underline flex items-center gap-1"
                  >
                    View All <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {activeDrafts.length === 0 ? (
                  <div className="neu-clay rounded-3xl p-8 text-center space-y-2">
                    <p className="font-display font-bold text-lg text-[#1C2B23]">No pending drafts</p>
                    <p className="text-xs text-[#5A6B5D]">
                      Click "Create New Trip" above to orchestrate a live itinerary.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {activeDrafts.slice(0, 4).map((t) => (
                      <motion.div
                        key={t.trip_id}
                        whileHover={{ y: -2 }}
                        onClick={() => navigate(`/trip/${t.trip_id}`)}
                        className="neu-clay rounded-2xl p-5 flex items-center justify-between gap-4 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="px-2.5 py-0.5 rounded-full bg-[#D96C4A]/12 text-[#D96C4A] text-[10px] font-bold uppercase">
                              {t.status}
                            </span>
                            <span className="font-mono text-[11px] text-[#5A6B5D]">{t.start_date}</span>
                          </div>
                          <p className="font-display font-bold text-lg text-[#1C2B23] truncate">
                            {t.from_location} → {t.destination}
                          </p>
                          <p className="text-xs text-[#5A6B5D]">
                            {t.num_days} Days • {t.num_people} Travelers • {t.transport_mode?.toUpperCase()}
                          </p>
                        </div>
                        <div className="w-10 h-10 rounded-full bg-[#1C2B23] text-white flex items-center justify-center shrink-0">
                          <ArrowRight className="w-4 h-4" />
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5">
                <PNRLiveLookup />
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default Dashboard;
