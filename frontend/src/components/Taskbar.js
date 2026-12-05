import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Navigation, History, LogOut, Settings } from 'lucide-react';
import { toast } from 'sonner';
import { useUI } from '../context/UIContext';

const Taskbar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isTaskbarSlid, logout } = useUI();

  const handleLogout = async () => {
    try {
      toast.success('Signed out from Y.A.S.H');
      await logout();
    } catch {
      toast.error('Logout failed');
    }
  };

  const menuItems = [
    { icon: Navigation, label: 'Planner', path: '/dashboard' },
    { icon: History, label: 'Archive', path: '/history' },
    { icon: Settings, label: 'Agency', path: '/profile' },
  ];

  return (
    <motion.div
      animate={{ y: isTaskbarSlid ? 120 : 0, opacity: isTaskbarSlid ? 0 : 1 }}
      transition={{ type: 'spring', stiffness: 320, damping: 28 }}
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] w-full max-w-fit px-4 pointer-events-none"
    >
      <nav className="taskbar-glass flex items-center gap-1.5 p-2 px-3 pointer-events-auto">
        {menuItems.map((item) => {
          const Icon = item.icon;
          const isActive = location.pathname === item.path;

          return (
            <button
              key={item.path}
              type="button"
              onClick={() => navigate(item.path)}
              className={`relative flex items-center gap-2 px-4 py-3 rounded-full transition-colors group ${
                isActive ? 'text-white' : 'text-[#5A6B5D] hover:text-[#1C2B23] hover:bg-white/60'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="dock-active-pill"
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                  className="absolute inset-0 rounded-full bg-[#D96C4A] shadow-md shadow-[#D96C4A]/30"
                />
              )}
              <Icon className="w-4 h-4 relative z-10" />
              <span className="text-xs font-bold relative z-10 hidden sm:inline">{item.label}</span>
            </button>
          );
        })}

        <div className="w-[1px] h-6 bg-[#1C2B23]/10 mx-1" />

        <button
          type="button"
          onClick={handleLogout}
          title="Sign Out"
          className="flex items-center justify-center p-3 rounded-full text-[#5A6B5D] hover:text-[#C94A4A] hover:bg-[#C94A4A]/10 transition-colors"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </nav>
    </motion.div>
  );
};

export default Taskbar;
