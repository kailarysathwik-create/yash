import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  Database,
  Cpu,
  Globe,
  CreditCard,
  Sparkles,
  RefreshCw,
  Wifi,
  Clock,
  Server,
  Radio,
  Mail,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { tripAPI, BACKEND_URL } from '../api/tripAPI';

const StatusBadge = ({ status }) => {
  const s = (status || 'unknown').toLowerCase();
  const styles =
    s === 'operational' || s === 'ok' || s === 'live' || s === 'connected'
      ? 'bg-[#4A7C59]/15 text-[#4A7C59] border-[#4A7C59]/30'
      : s === 'configured' || s === 'ready' || s === 'partial'
      ? 'bg-[#7BA4A8]/15 text-[#1C2B23] border-[#7BA4A8]/35'
      : s === 'degraded'
      ? 'bg-[#E6B861]/20 text-[#9c721f] border-[#E6B861]/40'
      : 'bg-[#C94A4A]/15 text-[#C94A4A] border-[#C94A4A]/30';

  return (
    <span className={`px-3 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wider ${styles}`}>
      {status || 'unknown'}
    </span>
  );
};

const Health = () => {
  const [snapshot, setSnapshot] = useState(null);
  const [streamSeries, setStreamSeries] = useState([]);
  const [sseState, setSseState] = useState('connecting');
  const [loading, setLoading] = useState(true);
  const [probing, setProbing] = useState(false);
  const [clientRtt, setClientRtt] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const eventSourceRef = useRef(null);

  const fetchHealth = useCallback(async (probeExternal = false) => {
    if (probeExternal) setProbing(true);
    else setLoading(true);
    setErrorMsg('');

    const t0 = performance.now();
    try {
      const data = await tripAPI.getDetailedHealth(probeExternal);
      setClientRtt(Math.round(performance.now() - t0));
      setSnapshot(data);
    } catch (err) {
      if (err.response?.status === 404) {
        // Fallback probe for basic /api/health when deployed Render backend is still on legacy version
        try {
          const tBasic = performance.now();
          const basic = await tripAPI.getBasicHealth();
          setClientRtt(Math.round(performance.now() - tBasic));
          setSnapshot({
            status: 'partial',
            version: basic.version || 'legacy',
            timestamp: new Date().toISOString(),
            system: {},
            services: {},
          });
          setSseState('unsupported');
          setErrorMsg(
            `Backend is online (${basic.version || 'legacy'}), but /api/health/detailed & SSE stream are not deployed on ${BACKEND_URL} yet. Redeploy backend/ on Render to unlock full telemetry.`
          );
          if (eventSourceRef.current) {
            eventSourceRef.current.close();
            eventSourceRef.current = null;
          }
          return;
        } catch {
          // fall through to generic unreachable message
        }
      }
      setErrorMsg(err.response?.data?.detail || err.message || 'Backend health probe unreachable');
    } finally {
      setLoading(false);
      setProbing(false);
    }
  }, []);

  useEffect(() => {
    fetchHealth(false);

    let es = null;
    try {
      const streamUrl = tripAPI.getHealthStreamUrl();
      es = new EventSource(streamUrl);
      eventSourceRef.current = es;

      es.onopen = () => setSseState('live');
      es.onerror = () => setSseState('reconnecting');
      es.onmessage = (evt) => {
        try {
          const packet = JSON.parse(evt.data);
          const tsLabel = new Date(packet.timestamp).toLocaleTimeString([], {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
          setStreamSeries((prev) => [
            ...prev.slice(-24),
            {
              time: tsLabel,
              db_ms: packet.db_latency_ms ?? 0,
              cpu: packet.system?.cpu_percent ?? 0,
              mem_mb: packet.system?.process_memory_mb ?? 0,
            },
          ]);
          setSnapshot((prev) =>
            prev
              ? {
                  ...prev,
                  timestamp: packet.timestamp,
                  system: packet.system || prev.system,
                  services: {
                    ...prev.services,
                    database: {
                      ...prev.services?.database,
                      status: packet.db_status || prev.services?.database?.status,
                      latency_ms: packet.db_latency_ms ?? prev.services?.database?.latency_ms,
                      tables: packet.tables || prev.services?.database?.tables,
                    },
                  },
                }
              : prev
          );
        } catch {
          // ignore malformed frame
        }
      };
    } catch {
      setSseState('unavailable');
    }

    return () => {
      if (es) es.close();
    };
  }, [fetchHealth]);

  const sys = snapshot?.system || {};
  const svcs = snapshot?.services || {};
  const db = svcs.database || {};
  const auth = svcs.auth || {};
  const ai = svcs.ai_engine || {};
  const geo = svcs.geo_routing || {};
  const pg = svcs.payment_gateways || {};
  const feeds = svcs.travel_feeds || {};
  const notif = svcs.notifications || {};

  const browserMemMb =
    typeof performance !== 'undefined' && performance.memory
      ? Math.round(performance.memory.usedJSHeapSize / (1024 * 1024))
      : null;

  return (
    <div className="min-h-screen p-6 md:p-10 text-[#1C2B23] selection:bg-[#D96C4A]/20">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Top Bar */}
        <header className="boarding-pass rounded-[2.2rem] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl neu-clay flex items-center justify-center text-[#D96C4A] relative">
              <Activity className="w-7 h-7" />
              {sseState === 'live' && (
                <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-[#4A7C59] border-2 border-white animate-pulse" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-[#7BA4A8]">
                  Live Telemetry Diagnostic
                </span>
                <StatusBadge status={snapshot?.status || (errorMsg ? 'down' : 'probing')} />
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-bold mt-1">
                Y.A.S.H System Health
              </h1>
              <p className="font-mono text-[11px] text-[#5A6B5D] mt-1">
                Target: {BACKEND_URL} • SSE Stream: {sseState.toUpperCase()}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => fetchHealth(false)}
              disabled={loading}
              className="neu-clay h-11 px-5 rounded-full text-xs font-bold inline-flex items-center gap-2"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh Snapshot
            </button>
            <button
              type="button"
              onClick={() => fetchHealth(true)}
              disabled={probing}
              className="h-11 px-6 rounded-full bg-[#D96C4A] hover:bg-[#C55B39] text-white text-xs font-bold inline-flex items-center gap-2 shadow-lg shadow-[#D96C4A]/25"
            >
              <Radio className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
              {probing ? 'Probing External APIs...' : 'Run Deep External Probe'}
            </button>
          </div>
        </header>

        {errorMsg && (
          <div className="rounded-3xl bg-[#C94A4A]/12 border border-[#C94A4A]/30 p-5 text-sm font-semibold text-[#C94A4A]">
            Backend Unreachable: {errorMsg}
          </div>
        )}

        {/* Primary Metrics Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
          <div className="neu-clay rounded-3xl p-6 space-y-2">
            <div className="flex items-center justify-between text-[#7BA4A8]">
              <span className="text-[10px] font-bold uppercase tracking-widest">Server Uptime</span>
              <Clock className="w-4 h-4" />
            </div>
            <p className="font-display text-2xl font-bold">{sys.uptime_formatted || '--'}</p>
            <p className="font-mono text-[11px] text-[#5A6B5D]">
              Python {sys.python_version || '--'} • PID {sys.pid || '--'}
            </p>
          </div>

          <div className="neu-clay rounded-3xl p-6 space-y-2">
            <div className="flex items-center justify-between text-[#4A7C59]">
              <span className="text-[10px] font-bold uppercase tracking-widest">Database RTT</span>
              <Database className="w-4 h-4" />
            </div>
            <p className="font-display text-2xl font-bold">
              {db.latency_ms != null ? `${db.latency_ms} ms` : '--'}
            </p>
            <p className="font-mono text-[11px] text-[#5A6B5D]">
              Supabase PostgreSQL ({db.status || '--'})
            </p>
          </div>

          <div className="neu-clay rounded-3xl p-6 space-y-2">
            <div className="flex items-center justify-between text-[#D96C4A]">
              <span className="text-[10px] font-bold uppercase tracking-widest">Process Load</span>
              <Cpu className="w-4 h-4" />
            </div>
            <p className="font-display text-2xl font-bold">
              {sys.process_memory_mb != null ? `${sys.process_memory_mb} MB` : '--'}
            </p>
            <p className="font-mono text-[11px] text-[#5A6B5D]">
              CPU {sys.cpu_percent != null ? `${sys.cpu_percent}%` : '--'} • RAM {sys.system_memory_used_pct ?? '--'}%
            </p>
          </div>

          <div className="neu-clay rounded-3xl p-6 space-y-2">
            <div className="flex items-center justify-between text-[#E6B861]">
              <span className="text-[10px] font-bold uppercase tracking-widest">Client Link</span>
              <Wifi className="w-4 h-4" />
            </div>
            <p className="font-display text-2xl font-bold">
              {clientRtt != null ? `${clientRtt} ms` : '--'}
            </p>
            <p className="font-mono text-[11px] text-[#5A6B5D]">
              {navigator.onLine ? 'Online' : 'Offline'}
              {browserMemMb != null ? ` • JS Heap ${browserMemMb}MB` : ''}
            </p>
          </div>
        </div>

        {/* Live Telemetry Sparkline Chart */}
        <section className="boarding-pass rounded-[2.2rem] p-6 sm:p-8 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7BA4A8]">
                Real-Time SSE Stream (3s Interval)
              </span>
              <h2 className="font-display text-2xl font-bold mt-0.5">Database Latency &amp; Memory</h2>
            </div>
            <span className="font-mono text-xs text-[#5A6B5D]">
              {streamSeries.length} live samples
            </span>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={streamSeries}>
                <defs>
                  <linearGradient id="dbLatencyGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#D96C4A" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#D96C4A" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="memGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#7BA4A8" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#7BA4A8" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(28,43,35,0.08)" />
                <XAxis dataKey="time" tick={{ fontSize: 10, fill: '#5A6B5D' }} />
                <YAxis tick={{ fontSize: 10, fill: '#5A6B5D' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '1rem',
                    border: '1px solid #E8E6E1',
                    backgroundColor: '#FFFFFF',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="db_ms"
                  name="DB RTT (ms)"
                  stroke="#D96C4A"
                  strokeWidth={2.5}
                  fill="url(#dbLatencyGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="mem_mb"
                  name="Process RAM (MB)"
                  stroke="#7BA4A8"
                  strokeWidth={2}
                  fill="url(#memGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Detailed Service Matrix */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {/* Supabase DB + Table Counts */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="neu-clay rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Database className="w-5 h-5 text-[#D96C4A]" />
                <h3 className="font-display font-bold text-lg">Supabase Tables</h3>
              </div>
              <StatusBadge status={db.status} />
            </div>
            <div className="space-y-2 text-xs font-mono">
              {Object.entries(db.tables || {}).map(([tbl, cnt]) => (
                <div key={tbl} className="neu-inset rounded-xl px-3.5 py-2 flex justify-between">
                  <span className="text-[#5A6B5D]">{tbl}</span>
                  <span className="font-bold text-[#1C2B23]">{cnt ?? 'err'} rows</span>
                </div>
              ))}
            </div>
          </motion.div>

          {/* Auth & AI Engine */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="neu-clay rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-5 h-5 text-[#D96C4A]" />
                <h3 className="font-display font-bold text-lg">Auth &amp; AI Engine</h3>
              </div>
              <StatusBadge status={ai.status} />
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="neu-inset rounded-xl p-3 flex justify-between items-center">
                <span className="font-bold">Supabase Auth</span>
                <span className="font-mono text-[#5A6B5D]">
                  {auth.status} {auth.latency_ms != null ? `(${auth.latency_ms}ms)` : ''}
                </span>
              </div>
              <div className="neu-inset rounded-xl p-3 flex justify-between items-center">
                <span className="font-bold">Groq ({ai.model || 'llama-3.3'})</span>
                <span className="font-mono text-[#5A6B5D]">
                  {ai.status} {ai.latency_ms != null ? `(${ai.latency_ms}ms)` : ''}
                </span>
              </div>
              <div className="neu-inset rounded-xl p-3 flex justify-between items-center">
                <span className="font-bold inline-flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#7BA4A8]" /> Mailer Dispatch
                </span>
                <span className="font-mono text-[#5A6B5D]">
                  {notif.email_configured ? notif.provider : 'WhatsApp Ready'}
                </span>
              </div>
            </div>
          </motion.div>

          {/* Payment Gateways */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="neu-clay rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <CreditCard className="w-5 h-5 text-[#D96C4A]" />
                <h3 className="font-display font-bold text-lg">Payment Rails</h3>
              </div>
              <StatusBadge
                status={
                  pg.cashfree?.platform_configured || pg.phonepe?.platform_configured
                    ? 'operational'
                    : 'configured'
                }
              />
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="neu-inset rounded-xl p-3 space-y-1">
                <div className="flex justify-between font-bold">
                  <span>Cashfree PG v3 ({pg.cashfree?.env || 'sandbox'})</span>
                  <span className="font-mono">
                    {pg.cashfree?.platform_configured ? 'Platform Keys' : 'Agency Keys'}
                  </span>
                </div>
                {pg.cashfree?.network_probe && (
                  <p className="font-mono text-[10px] text-[#5A6B5D]">
                    Endpoint RTT: {pg.cashfree.network_probe.latency_ms}ms (HTTP {pg.cashfree.network_probe.status_code ?? 'err'})
                  </p>
                )}
              </div>
              <div className="neu-inset rounded-xl p-3 space-y-1">
                <div className="flex justify-between font-bold">
                  <span>PhonePe PG v2 ({pg.phonepe?.env || 'sandbox'})</span>
                  <span className="font-mono">
                    {pg.phonepe?.platform_configured ? 'Platform Keys' : 'Agency Keys'}
                  </span>
                </div>
                {pg.phonepe?.network_probe && (
                  <p className="font-mono text-[10px] text-[#5A6B5D]">
                    Endpoint RTT: {pg.phonepe.network_probe.latency_ms}ms (HTTP {pg.phonepe.network_probe.status_code ?? 'err'})
                  </p>
                )}
              </div>
            </div>
          </motion.div>

          {/* Geo & Open Routing */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="neu-clay rounded-3xl p-6 space-y-4 md:col-span-2 lg:col-span-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Globe className="w-5 h-5 text-[#7BA4A8]" />
                <h3 className="font-display font-bold text-lg">Open Geo, Weather &amp; Routing Stack</h3>
              </div>
              <StatusBadge status={geo.status} />
            </div>

            {geo.nominatim ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                {[
                  { label: 'Nominatim Geocoder', data: geo.nominatim },
                  { label: 'OSRM Road Router', data: geo.osrm },
                  { label: 'Open-Meteo Weather', data: geo.open_meteo },
                ].map(({ label, data }) => (
                  <div key={label} className="neu-inset rounded-2xl p-4 space-y-1">
                    <p className="font-bold text-[#1C2B23]">{label}</p>
                    <p className="font-mono text-[11px] text-[#4A7C59]">
                      {data?.reachable ? `Reachable (${data.latency_ms}ms)` : `Error (${data?.error || 'down'})`}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#5A6B5D]">
                Click &ldquo;Run Deep External Probe&rdquo; above to measure live round-trip latency to Nominatim, OSRM, Open-Meteo, Groq, Cashfree, PhonePe &amp; RapidAPI.
              </p>
            )}
          </motion.div>

          {/* RapidAPI Travel Feeds */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="neu-clay rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Server className="w-5 h-5 text-[#D96C4A]" />
                <h3 className="font-display font-bold text-lg">Travel APIs</h3>
              </div>
              <StatusBadge status={feeds.rapidapi_configured ? 'configured' : 'unconfigured'} />
            </div>
            <div className="space-y-2 text-[11px] font-mono text-[#5A6B5D]">
              <p>• Flights: sky-scrapper.p.rapidapi.com</p>
              <p>• Trains: irctc1.p.rapidapi.com</p>
              <p>• Stays: booking-com + OSM Overpass</p>
              {feeds.rapidapi_probe && (
                <p className="text-[#1C2B23] font-bold pt-1">
                  Probe: HTTP {feeds.rapidapi_probe.status_code} ({feeds.rapidapi_probe.latency_ms}ms)
                </p>
              )}
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
};

export default Health;
