import React from 'react';
import { motion } from 'framer-motion';

/**
 * Topographic Contour & Warm Mineral Dust Backdrop
 * Custom ambient layer tailored for Y.A.S.H Terra-Aero Glass-Neumorphism.
 */
const Particles = () => {
  const dustSpecs = [
    { size: 5, left: '8%', dur: 22, delay: 0, color: 'rgba(217, 108, 74, 0.28)' },
    { size: 7, left: '19%', dur: 28, delay: 3, color: 'rgba(123, 164, 168, 0.30)' },
    { size: 4, left: '34%', dur: 24, delay: 1.5, color: 'rgba(217, 108, 74, 0.22)' },
    { size: 6, left: '49%', dur: 31, delay: 4, color: 'rgba(74, 124, 89, 0.22)' },
    { size: 8, left: '66%', dur: 26, delay: 2, color: 'rgba(123, 164, 168, 0.28)' },
    { size: 5, left: '78%', dur: 21, delay: 5, color: 'rgba(230, 184, 97, 0.32)' },
    { size: 6, left: '91%', dur: 29, delay: 0.8, color: 'rgba(217, 108, 74, 0.24)' },
  ];

  return (
    <div className="fixed inset-0 pointer-events-none -z-20 overflow-hidden">
      {/* Subtle Topographic SVG Contour Map */}
      <svg
        className="absolute inset-0 w-full h-full opacity-[0.045] text-[#1C2B23] animate-topo"
        viewBox="0 0 1440 900"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
      >
        <path d="M-80 220 C 260 120, 480 340, 820 220 S 1260 120, 1520 260" stroke="currentColor" strokeWidth="1.2" />
        <path d="M-80 280 C 240 190, 500 390, 840 280 S 1260 180, 1520 320" stroke="currentColor" strokeWidth="1" />
        <path d="M-80 350 C 220 260, 520 450, 860 340 S 1260 250, 1520 390" stroke="currentColor" strokeWidth="1" />
        <path d="M-80 540 C 280 460, 560 660, 910 540 S 1280 440, 1540 580" stroke="currentColor" strokeWidth="1.2" />
        <path d="M-80 620 C 310 530, 590 740, 940 620 S 1300 520, 1540 660" stroke="currentColor" strokeWidth="0.9" />
        <circle cx="1160" cy="210" r="160" stroke="currentColor" strokeWidth="0.8" strokeDasharray="6 8" />
        <circle cx="1160" cy="210" r="230" stroke="currentColor" strokeWidth="0.7" />
        <circle cx="240" cy="700" r="190" stroke="currentColor" strokeWidth="0.8" strokeDasharray="4 10" />
      </svg>

      {/* Warm Ambient Mineral Orbs */}
      <div className="absolute -top-32 -right-32 w-[540px] h-[540px] rounded-full bg-[#D96C4A]/[0.07] blur-[120px]" />
      <div className="absolute top-[40%] -left-32 w-[520px] h-[520px] rounded-full bg-[#7BA4A8]/[0.11] blur-[120px]" />
      <div className="absolute -bottom-32 right-[22%] w-[460px] h-[460px] rounded-full bg-[#E6B861]/[0.07] blur-[110px]" />

      {/* Gentle Rising Mineral Dust Particles */}
      {dustSpecs.map((p, idx) => (
        <motion.div
          key={idx}
          className="absolute rounded-full"
          style={{
            width: `${p.size}px`,
            height: `${p.size}px`,
            left: p.left,
            bottom: '-24px',
            backgroundColor: p.color,
          }}
          animate={{
            y: ['0vh', '-115vh'],
            x: [0, idx % 2 === 0 ? 28 : -24, 0],
            opacity: [0, 0.85, 0],
          }}
          transition={{
            duration: p.dur,
            repeat: Infinity,
            delay: p.delay,
            ease: 'linear',
          }}
        />
      ))}
    </div>
  );
};

export default Particles;
