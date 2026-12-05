import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { toPng } from 'html-to-image';
import {
  History as HistoryIcon,
  RefreshCw,
  Calendar,
  Users,
  Plane,
  Train,
  Car,
  ArrowRight,
  LoaderCircle,
  Building2,
  User,
  Search,
} from 'lucide-react';
import { tripAPI } from '../api/tripAPI';

const HistoryPage = () => {
  const navigate = useNavigate();
  const [trips, setTrips] = useState([]);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const agencyRef = useRef(null);
  const customerRef = useRef(null);
  const [captureTrip, setCaptureTrip] = useState(null);
  const [isCapturing, setIsCapturing] = useState(false);

  const fetchHistory = async () => {
    setLoading(true);
    try {
      const [data, userData] = await Promise.all([
        tripAPI.getTrips(),
        tripAPI.auth.getMe(),
      ]);
      setTrips(Array.isArray(data) ? data : (data?.trips || []));
      setUser(userData);
    } catch (error) {
      toast.error('Failed to load trip archive');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const initiateCapture = async (e, trip, type) => {
    e.stopPropagation();
    setCaptureTrip(trip);
    setIsCapturing(true);
    toast.loading(`Preparing ${type === 'agency' ? 'Agency Master' : 'Voyager Copy'}...`, { id: 'capture' });

    setTimeout(async () => {
      try {
        const ref = type === 'agency' ? agencyRef : customerRef;
        if (!ref.current) throw new Error('Capture target unavailable');
        const dataUrl = await toPng(ref.current, { quality: 1, pixelRatio: 2, backgroundColor: '#FFFFFF' });
        const link = document.createElement('a');
        link.download = `YASH_${type.toUpperCase()}_${(trip.trip_id || 'TRIP').slice(-6)}.png`;
        link.href = dataUrl;
        link.click();
        toast.success(`${type === 'agency' ? 'Agency Master' : 'Voyager Copy'} downloaded`, { id: 'capture' });
      } catch {
        toast.error('PNG export failed', { id: 'capture' });
      } finally {
        setCaptureTrip(null);
        setIsCapturing(false);
      }
    }, 350);
  };

  const filteredTrips = trips.filter((t) => {
    const matchesFilter =
      filterStatus === 'all' ||
      (filterStatus === 'completed' ? t.status === 'completed' : t.status !== 'completed');
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (t.from_location || '').toLowerCase().includes(q) ||
      (t.destination || '').toLowerCase().includes(q) ||
      (t.trip_id || '').toLowerCase().includes(q);
    return matchesFilter && matchesSearch;
  });

  return (
    <div className="min-h-screen pb-32 text-[#1C2B23]">
      <main className="max-w-7xl mx-auto px-6 py-12 md:py-16 space-y-10">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl neu-clay flex items-center justify-center text-[#D96C4A]">
              <HistoryIcon className="w-7 h-7" />
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
                Verified Chronicles
              </span>
              <h1 className="font-display text-4xl font-bold text-[#1C2B23]">Mission Archive</h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#5A6B5D] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search city or ref..."
                className="neu-inset h-11 pl-10 pr-4 rounded-full text-xs font-semibold outline-none w-52"
              />
            </div>

            <div className="terra-glass p-1 rounded-full flex items-center gap-1">
              {[
                { id: 'all', label: 'All' },
                { id: 'completed', label: 'Settled' },
                { id: 'draft', label: 'Drafts' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterStatus(tab.id)}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${
                    filterStatus === tab.id ? 'bg-[#D96C4A] text-white' : 'text-[#5A6B5D]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={fetchHistory}
              className="neu-clay h-11 px-4 rounded-full text-xs font-bold inline-flex items-center gap-2 text-[#1C2B23]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Sync
            </button>
          </div>
        </header>

        {loading ? (
          <div className="py-32 flex flex-col items-center gap-4">
            <LoaderCircle className="w-10 h-10 text-[#D96C4A] animate-spin" />
            <p className="font-mono text-xs uppercase tracking-widest text-[#5A6B5D]">Loading Archive</p>
          </div>
        ) : filteredTrips.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 card-3d-wrapper">
            {filteredTrips.map((trip, i) => {
              const mode = (trip.transport_mode || 'flight').toLowerCase();
              const isCompleted = trip.status === 'completed';

              return (
                <motion.div
                  key={trip.trip_id}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04 }}
                  onClick={() => navigate(`/trip/${trip.trip_id}`)}
                  className="card-3d boarding-pass rounded-3xl p-7 cursor-pointer flex flex-col justify-between gap-6"
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span
                        className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                          isCompleted
                            ? 'bg-[#4A7C59]/15 text-[#4A7C59]'
                            : 'bg-[#D96C4A]/15 text-[#D96C4A]'
                        }`}
                      >
                        {trip.status}
                      </span>
                      <span className="font-mono text-[11px] text-[#5A6B5D]">
                        {trip.created_at ? new Date(trip.created_at).toLocaleDateString() : ''}
                      </span>
                    </div>

                    <h3 className="font-display text-2xl font-bold text-[#1C2B23] leading-snug">
                      {trip.from_location} <ArrowRight className="inline w-4 h-4 text-[#D96C4A] mx-1" /> {trip.destination}
                    </h3>

                    <div className="space-y-2 text-xs font-semibold text-[#5A6B5D]">
                      <p className="flex items-center gap-2">
                        <Calendar className="w-3.5 h-3.5 text-[#7BA4A8]" />
                        {trip.start_date} • {trip.num_days} Days
                      </p>
                      <p className="flex items-center gap-2">
                        <Users className="w-3.5 h-3.5 text-[#7BA4A8]" />
                        {trip.num_people} Travelers
                      </p>
                    </div>
                  </div>

                  <div>
                    <div className="boarding-divider mb-4" />
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-9 h-9 rounded-xl neu-inset flex items-center justify-center text-[#D96C4A]">
                          {mode === 'flight' && <Plane className="w-4 h-4" />}
                          {mode === 'train' && <Train className="w-4 h-4" />}
                          {mode === 'car' && <Car className="w-4 h-4" />}
                        </div>
                        <span className="font-mono text-xs font-bold text-[#1C2B23]">
                          {trip.total_amount ? `₹${Number(trip.total_amount).toLocaleString()}` : mode.toUpperCase()}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isCapturing}
                          onClick={(e) => initiateCapture(e, trip, 'agency')}
                          className="w-9 h-9 rounded-xl neu-clay flex items-center justify-center text-[#1C2B23] hover:text-[#D96C4A]"
                          title="Download Agency Copy (PNG)"
                        >
                          <Building2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={isCapturing}
                          onClick={(e) => initiateCapture(e, trip, 'customer')}
                          className="w-9 h-9 rounded-xl neu-clay flex items-center justify-center text-[#7BA4A8] hover:text-[#D96C4A]"
                          title="Download Voyager Copy (PNG)"
                        >
                          <User className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        ) : (
          <div className="neu-clay rounded-[2.5rem] p-16 text-center space-y-4">
            <HistoryIcon className="w-12 h-12 text-[#7BA4A8] mx-auto" />
            <h2 className="font-display text-2xl font-bold text-[#1C2B23]">No Trips Found</h2>
            <p className="text-xs text-[#5A6B5D] max-w-sm mx-auto">
              Start a new mission from the Planner dashboard to build your agency archive.
            </p>
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="mt-2 px-7 py-3 rounded-full bg-[#D96C4A] text-white text-xs font-bold shadow-lg"
            >
              Launch Planner
            </button>
          </div>
        )}
      </main>

      {/* Safe Hidden Capture Portal (only mounts when captureTrip is non-null!) */}
      {captureTrip && (
        <div className="fixed -left-[4000px] top-0 pointer-events-none">
          <div ref={customerRef} className="w-[800px] bg-white p-16 text-[#1C2B23]">
            <div className="bg-[#1C2B23] p-10 -mx-16 -mt-16 mb-10 flex justify-between items-center text-white">
              <div>
                <h1 className="text-3xl font-bold uppercase">{user?.organization || 'Y.A.S.H Agency'}</h1>
                <p className="text-xs uppercase tracking-widest opacity-70 mt-1">Voyager Blueprint</p>
              </div>
              <div className="text-right">
                <p className="text-2xl font-bold">{(captureTrip.destination || 'TRIP').toUpperCase()}</p>
                <p className="text-xs opacity-70">{captureTrip.num_days || 1} Days • {captureTrip.start_date}</p>
              </div>
            </div>
            <div className="space-y-6">
              {(captureTrip.itinerary?.days || (Array.isArray(captureTrip.itinerary) ? captureTrip.itinerary : [])).map((day, idx) => (
                <div key={idx} className="pl-6 border-l-2 border-[#D96C4A]">
                  <h3 className="text-lg font-bold mb-2">Day {idx + 1}: {day.title}</h3>
                  <div className="space-y-1">
                    {(day.activities || []).map((act, i) => (
                      <p key={i} className="text-xs text-[#5A6B5D]">• {act}</p>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="pt-12 text-center text-[10px] font-mono uppercase tracking-[0.3em] text-[#5A6B5D]">
              Y.A.S.H crafted by KPN Studios
            </div>
          </div>

          <div ref={agencyRef} className="w-[900px] bg-white p-16 text-[#1C2B23]">
            <div className="bg-[#D96C4A] p-10 -mx-16 -mt-16 mb-10 flex justify-between items-center text-white">
              <div>
                <h1 className="text-3xl font-bold uppercase">{user?.organization || 'Y.A.S.H Agency'}</h1>
                <p className="text-xs uppercase tracking-widest opacity-80 mt-1">Agency Master Record</p>
              </div>
              <div className="text-right">
                <p className="text-xl font-bold">₹{(captureTrip.total_amount || 0).toLocaleString()}</p>
                <p className="text-xs opacity-80">Ref: {(captureTrip.trip_id || '').slice(-8)}</p>
              </div>
            </div>
            <table className="w-full border border-[#E8E6E1] text-left text-sm mb-8">
              <thead className="bg-[#F7F5F0]">
                <tr>
                  <th className="p-4">Traveler</th>
                  <th className="p-4">Age / Gender</th>
                  <th className="p-4">Proof</th>
                </tr>
              </thead>
              <tbody>
                {(captureTrip.tourists || []).map((p, idx) => (
                  <tr key={idx} className="border-t border-[#E8E6E1]">
                    <td className="p-4 font-bold">{p.name || 'Traveler'}</td>
                    <td className="p-4">{p.age || '-'} • {p.gender || '-'}</td>
                    <td className="p-4 font-mono text-xs">{p.proof || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="text-center text-[10px] font-mono uppercase tracking-[0.3em] text-[#5A6B5D]">
              Y.A.S.H crafted by KPN Studios
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default HistoryPage;
