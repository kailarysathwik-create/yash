/**
 * Trip API Client - Integrates with Y.A.S.H Real-Time Backend
 * Supports both HttpOnly cookies and resilient Bearer session tokens.
 */
import axios from 'axios';

export const BACKEND_URL = (
  process.env.REACT_APP_BACKEND_URL ||
  process.env.REACT_APP_API_URL ||
  'http://localhost:8000'
)
  .trim()
  .replace(/\/+$/, '');

const API = `${BACKEND_URL}/api`;
const TOKEN_KEY = 'yash_session_token';

export const sessionTokenStore = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  },
  set: (token) => {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
    } catch {
      // ignore storage errors
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // ignore storage errors
    }
  },
};

const apiClient = axios.create({
  baseURL: API,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use(
  (config) => {
    const token = sessionTokenStore.get();
    if (token && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      sessionTokenStore.clear();
    }
    return Promise.reject(error);
  }
);

export const tripAPI = {
  // Geo, Weather & Live Routing
  searchCities: async (query) => {
    const response = await apiClient.get('/geo/search-cities', { params: { q: query } });
    return response.data?.cities || [];
  },

  getRouteContext: async (origin, destination, startDate, numDays) => {
    const response = await apiClient.get('/geo/route-context', {
      params: { origin, destination, start_date: startDate, num_days: numDays },
    });
    return response.data;
  },

  // Create a new trip
  createTrip: async (tripDetails) => {
    const response = await apiClient.post('/trips/create', tripDetails);
    return response.data;
  },

  getTrip: async (tripId) => {
    const response = await apiClient.get(`/trips/${tripId}`);
    return response.data;
  },

  getTrips: async () => {
    const response = await apiClient.get('/trips');
    return response.data;
  },

  generateTransport: async (tripId) => {
    const response = await apiClient.post(`/trips/${tripId}/generate-transport`, {});
    return response.data;
  },

  generateStays: async (tripId, budget) => {
    const response = await apiClient.post(`/trips/${tripId}/generate-stays`, { budget });
    return response.data;
  },

  generateItinerary: async (tripId, bookingData = {}) => {
    const response = await apiClient.post(`/trips/${tripId}/generate-itinerary`, bookingData);
    return response.data;
  },

  resyncItinerary: async (tripId, bookingData = {}) => {
    const response = await apiClient.post(`/trips/${tripId}/resync-itinerary`, bookingData);
    return response.data;
  },

  orchestrateTrip: async (tripId) => {
    const [transportRes, stayRes, itineraryRes] = await Promise.allSettled([
      apiClient.post(`/trips/${tripId}/generate-transport`, {}),
      apiClient.post(`/trips/${tripId}/generate-stays`, {}),
      apiClient.post(`/trips/${tripId}/generate-itinerary`, {}),
    ]);

    const tData = transportRes.status === 'fulfilled' ? transportRes.value.data : {};
    const sData = stayRes.status === 'fulfilled' ? stayRes.value.data : {};
    const iData = itineraryRes.status === 'fulfilled' ? itineraryRes.value.data : {};

    return {
      transports: tData.transport_options || { onward: [], return: [] },
      transportMeta: tData.meta || null,
      stays: sData.stay_options || [],
      stayMeta: sData.meta || null,
      itinerary: iData.itinerary?.days || iData.itinerary || [],
      itineraryError: itineraryRes.status === 'rejected' ? (itineraryRes.reason?.response?.data?.detail || itineraryRes.reason?.message) : null,
    };
  },

  selectTransport: async (tripId, payload) => {
    const response = await apiClient.post(`/trips/${tripId}/select-transport`, payload);
    return response.data;
  },

  selectStays: async (tripId, payload) => {
    const response = await apiClient.post(`/trips/${tripId}/select-stays`, payload);
    return response.data;
  },

  updateItinerary: async (tripId, itinerary) => {
    const payload = Array.isArray(itinerary) ? { days: itinerary } : itinerary;
    const response = await apiClient.put(`/trips/${tripId}/itinerary`, payload);
    return response.data;
  },

  updateTouristDetails: async (tripId, touristDetails) => {
    const response = await apiClient.post(`/trips/${tripId}/tourist-details`, touristDetails);
    return response.data;
  },

  getPaymentInfo: async (tripId) => {
    const response = await apiClient.get(`/trips/${tripId}/payment-info`);
    return response.data;
  },

  getPaymentGatewayStatus: async () => {
    const response = await apiClient.get('/payment-gateway/status');
    return response.data;
  },

  createPaymentOrder: async (payload) => {
    const response = await apiClient.post('/payments/create-order', payload);
    return response.data;
  },

  verifyPaymentOrder: async (payload) => {
    const response = await apiClient.post('/payments/verify', payload);
    return response.data;
  },

  confirmPayment: async (tripId, paymentPayload) => {
    const response = await apiClient.post(`/trips/${tripId}/confirm-payment`, paymentPayload);
    return response.data;
  },

  auth: {
    login: async (email) => {
      const response = await apiClient.post('/auth/login', { email });
      return response.data;
    },

    loginWithGoogle: async () => {
      const response = await apiClient.post('/auth/google', {});
      if (response.data?.url) {
        window.location.href = response.data.url;
      }
      return response.data;
    },

    logout: async () => {
      try {
        await apiClient.post('/auth/logout', {});
      } finally {
        sessionTokenStore.clear();
      }
      return { message: 'Logged out' };
    },

    getMe: async () => {
      const response = await apiClient.get('/auth/me');
      return response.data.user;
    },

    getMeFull: async () => {
      const response = await apiClient.get('/auth/me');
      return response.data;
    },

    session: async (accessToken) => {
      const response = await apiClient.post('/auth/session', { access_token: accessToken });
      if (response.data?.session_token) {
        sessionTokenStore.set(response.data.session_token);
      }
      return response.data;
    },

    onboarding: async (formData) => {
      const response = await apiClient.post('/onboarding', formData);
      return response.data;
    },

    updateProfile: async (profileData) => {
      const response = await apiClient.put('/user/profile', profileData);
      return response.data;
    },
  },

  fetchPNRStatus: async (pnr) => {
    const response = await apiClient.post('/fetch-pnr-status', { pnr });
    return response.data;
  },

  sendManifest: async (manifestData) => {
    const response = await apiClient.post('/trip/send-manifest', manifestData);
    return response.data;
  },

  getMasterDashboard: async () => {
    const response = await apiClient.get('/master/agencies');
    return response.data;
  },

  toggleAgency: async (userId) => {
    const response = await apiClient.post(`/master/agency/${userId}/toggle`);
    return response.data;
  },

  // Real-time Diagnostics (only consumed by hidden /health page)
  getBasicHealth: async () => {
    const response = await apiClient.get('/health');
    return response.data;
  },

  getDetailedHealth: async (probe = false) => {
    const response = await apiClient.get('/health/detailed', { params: { probe } });
    return response.data;
  },

  getHealthStreamUrl: () => `${API}/health/stream`,
};

export default apiClient;
