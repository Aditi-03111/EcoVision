import React, { useState } from 'react';
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  Camera,
  PawPrint,
  Play,
  ArrowRight,
  ChevronRight,
  X,
  Cpu,
  Activity,
  Layers,
  Radio,
  Eye,
  Zap,
  CheckCircle2,
  AlertTriangle,
  Sliders,
  Database,
  MapPin,
  Clock,
  Sparkles
} from 'lucide-react';

export function LandingPage({ onOpenApp }) {
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('pipeline');
  const [selectedNode, setSelectedNode] = useState('Node 07');

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-200 antialiased selection:bg-blue-500/30 selection:text-blue-200 overflow-x-hidden">
      {/* SECTION 1 - PILL NAVBAR */}
      <nav className="fixed top-6 inset-x-0 z-50 mx-auto max-w-6xl px-4 sm:px-6">
        <div className="glass-nav rounded-full px-5 sm:px-7 py-3.5 flex items-center justify-between shadow-2xl transition-all">
          {/* Logo */}
          <a href="#" className="flex items-center gap-3 group">
            <div className="w-9 h-9 rounded-full bg-white flex items-center justify-center text-neutral-950 shadow-md group-hover:scale-105 transition-transform duration-300">
              <ShieldCheck className="w-5 h-5 text-neutral-950 stroke-[2.2]" />
            </div>
            <span className="font-semibold text-sm tracking-tight text-white group-hover:text-blue-300 transition-colors">
              EcoVision
            </span>
          </a>

          {/* Center Links */}
          <div className="hidden md:flex items-center gap-7 text-xs font-medium text-neutral-300 tracking-wide">
            <a href="#live-preview" className="hover:text-white transition-colors duration-200">
              Live Monitor
            </a>
            <a href="#how-it-works" className="hover:text-white transition-colors duration-200">
              Re-ID Database
            </a>
            <a href="#live-preview" className="hover:text-white transition-colors duration-200">
              Threat Alerts
            </a>
            <a href="#how-it-works" className="hover:text-white transition-colors duration-200">
              Pipeline
            </a>
            <a href="#tech-stack" className="hover:text-white transition-colors duration-200">
              Analytics
            </a>
            {/* Green pill: Edge Nodes Online */}
            <button
              onClick={onOpenApp}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200 transition-all text-xs"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
              Edge Nodes Online
            </button>
          </div>

          {/* Right Action */}
          <div className="flex items-center gap-3">
            <button
              onClick={onOpenApp}
              className="bg-neutral-200 text-neutral-900 rounded-full px-5 py-2 text-xs font-medium hover:bg-white hover:shadow-lg transition-all duration-300 active:scale-95"
            >
              Open Dashboard
            </button>
          </div>
        </div>
      </nav>

      {/* SECTION 2 - SPLIT HERO */}
      <section className="relative pt-32 pb-20 md:pt-40 md:pb-28 max-w-6xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
          {/* Left Column (col-span-5) */}
          <div className="lg:col-span-5 flex flex-col items-start gap-6">
            {/* Top Pill Badge */}
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium border border-neutral-800 bg-neutral-900/60 text-neutral-300 shadow-inner">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>New: Night-Vision Re-ID with CLAHE + Siamese Networks</span>
            </div>

            {/* Headline */}
            <h1 className="text-5xl sm:text-6xl lg:text-7xl font-bold tracking-tight text-white leading-[1.06]">
              Guarding Wildlife, <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-neutral-100 via-neutral-300 to-neutral-400">
                Without a Collar.
              </span>
            </h1>

            {/* Subtext */}
            <p className="text-neutral-400 text-base sm:text-lg font-light leading-relaxed max-w-lg">
              Non-invasive individual animal re-identification and real-time anti-poaching alerts. EcoVision recognizes tigers and leopards by their stripes and spots across day and night, and notifies rangers within seconds of a human or vehicle intrusion.
            </p>

            {/* CTA Buttons */}
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                onClick={onOpenApp}
                className="bg-blue-600 hover:bg-blue-500 text-white font-medium text-sm px-7 py-3.5 rounded-2xl shadow-[0_0_40px_-10px_rgba(37,99,235,0.4)] transition-all duration-300 active:scale-95 flex items-center gap-2 group"
              >
                Open Dashboard
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </button>

              <button
                onClick={() => setIsVideoModalOpen(true)}
                className="border border-white/20 hover:border-white/40 text-neutral-200 font-medium text-sm px-6 py-3.5 rounded-2xl hover:bg-white/5 transition-all duration-300 flex items-center gap-2"
              >
                <Play className="w-4 h-4 fill-white" />
                Watch Demo
              </button>
            </div>

            {/* Metrics & Icons Row (Replaces Avatars + Rating) */}
            <div className="flex items-center gap-4 pt-6 border-t border-neutral-900/80 w-full">
              <div className="flex -space-x-2">
                <div className="w-10 h-10 rounded-full bg-neutral-900 border border-white/15 flex items-center justify-center text-blue-400 shadow-lg">
                  <Camera className="w-4 h-4" />
                </div>
                <div className="w-10 h-10 rounded-full bg-neutral-900 border border-white/15 flex items-center justify-center text-emerald-400 shadow-lg">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="w-10 h-10 rounded-full bg-neutral-900 border border-white/15 flex items-center justify-center text-purple-400 shadow-lg">
                  <PawPrint className="w-4 h-4" />
                </div>
              </div>

              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-white text-xs sm:text-sm font-semibold">
                    94.8% Rank-1 Re-ID · &lt;38ms Edge Inference
                  </span>
                </div>
                <p className="text-neutral-400 text-xs mt-0.5">
                  Real-time Siamese triplet embeddings on NVIDIA Jetson edge nodes
                </p>
              </div>
            </div>
          </div>

          {/* Right Column (col-span-7) - Exact Grid Structure */}
          <div className="lg:col-span-7 relative">
            <div className="h-[480px] sm:h-[560px] md:h-[600px] grid grid-cols-2 grid-rows-2 gap-4 relative">
              {/* Card 1: Tall Image (row-span-2) - RE-IDENTIFICATION */}
              <div className="row-span-2 rounded-[2rem] overflow-hidden relative group shadow-2xl bg-neutral-900 border border-neutral-800/50">
                <img
                  src="/uploads/ecovision-tiger-poach-sample.jpg"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = 'https://images.unsplash.com/photo-1561731216-c3a4d99437d5?q=80&w=1000&auto=format&fit=crop';
                  }}
                  alt="Stripe-Level Individual Tiger Re-ID"
                  className="w-full h-full object-cover duration-700 group-hover:scale-105 transition-transform"
                />

                {/* Tactical HUD Overlay on Tiger */}
                <div className="absolute inset-0 bg-gradient-to-t from-neutral-950/90 via-neutral-950/20 to-neutral-950/30 pointer-events-none" />

                {/* In-Image Feature Extraction Bounding Box */}
                <div className="absolute top-[28%] left-[16%] right-[16%] bottom-[32%] border border-emerald-400/50 rounded-lg pointer-events-none">
                  {/* Corner Reticles */}
                  <div className="absolute -top-1 -left-1 w-3 h-3 border-t-2 border-l-2 border-emerald-400"></div>
                  <div className="absolute -top-1 -right-1 w-3 h-3 border-t-2 border-r-2 border-emerald-400"></div>
                  <div className="absolute -bottom-1 -left-1 w-3 h-3 border-b-2 border-l-2 border-emerald-400"></div>
                  <div className="absolute -bottom-1 -right-1 w-3 h-3 border-b-2 border-r-2 border-emerald-400"></div>
                  <div className="absolute -top-4 left-2 px-1.5 py-0.5 bg-emerald-950/90 border border-emerald-500/40 rounded text-[9px] font-mono text-emerald-300 font-bold uppercase tracking-wider">
                    STRIPE-MASK 128-D
                  </div>
                </div>

                {/* Match Chip Top Right */}
                <div className="absolute top-4 right-4 glass-card px-3 py-1.5 rounded-xl border border-emerald-500/30 flex items-center gap-2 shadow-lg backdrop-blur-md">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  <span className="text-[10px] font-mono font-bold text-emerald-300 tracking-wider">
                    MATCH: T-014 · 0.12
                  </span>
                </div>

                {/* Bottom Card Info */}
                <div className="absolute bottom-6 left-6 right-6">
                  <span className="text-[10px] uppercase tracking-widest text-emerald-400 font-semibold px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-800/40">
                    RE-IDENTIFICATION
                  </span>
                  <h3 className="text-white font-medium text-lg mt-1.5">
                    Stripe-Level Individual ID
                  </h3>
                  <p className="text-[11px] text-neutral-300 mt-0.5">
                    95% cosine similarity vs catalog
                  </p>
                </div>
              </div>

              {/* Card 2: Top Right - NIGHT VISION (CLAHE-Enhanced IR Feed) */}
              <div className="rounded-[2rem] overflow-hidden relative group shadow-2xl bg-neutral-900 border border-neutral-800/50">
                <div className="w-full h-full relative">
                  {/* Split visual: Left is dark IR, Right is CLAHE enhanced */}
                  <img
                    src="/uploads/ecovision-rhino-sample.jpg"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = 'https://images.unsplash.com/photo-1547970810-dc1eac37d174?q=80&w=1000&auto=format&fit=crop';
                    }}
                    alt="CLAHE-Enhanced IR Feed"
                    className="w-full h-full object-cover duration-700 group-hover:scale-105 transition-transform filter grayscale contrast-150"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-neutral-950/90 via-transparent to-transparent pointer-events-none" />
                  
                  {/* Before/After Split Line Pill */}
                  <div className="absolute top-3 left-3 right-3 flex items-center justify-between text-[9px] font-mono text-neutral-300 pointer-events-none">
                    <span className="px-2 py-0.5 rounded bg-black/60 backdrop-blur-sm border border-white/10">
                      RAW IR 850nm
                    </span>
                    <span className="px-2 py-0.5 rounded bg-purple-950/80 text-purple-300 border border-purple-800/50">
                      CLAHE CLIP: 2.0
                    </span>
                  </div>

                  {/* Scanline Pattern */}
                  <div className="absolute inset-0 bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%)] bg-[length:100%_4px] pointer-events-none opacity-40"></div>
                </div>

                <div className="absolute bottom-4 left-4 right-4">
                  <span className="text-[10px] uppercase tracking-widest text-purple-400 font-semibold px-2 py-0.5 rounded bg-purple-950/60 border border-purple-800/40">
                    NIGHT VISION
                  </span>
                  <h3 className="text-white font-medium text-sm mt-1">
                    CLAHE-Enhanced IR Feed
                  </h3>
                </div>
              </div>

              {/* Card 3: Bottom Right - THREAT DETECTION (Intruder & Vehicle Alerts) */}
              <div className="rounded-[2rem] overflow-hidden relative group shadow-2xl bg-neutral-900 border border-neutral-800/50">
                <img
                  src="/murchison-savannah.jpg"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = 'https://images.unsplash.com/photo-1547471080-7cc2caa01a7e?q=80&w=1000&auto=format&fit=crop';
                  }}
                  alt="Intruder & Vehicle Alerts with YOLOv8"
                  className="w-full h-full object-cover duration-700 group-hover:scale-105 transition-transform brightness-75 contrast-125"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-neutral-950/90 via-transparent to-transparent pointer-events-none" />

                {/* YOLOv8 Simulated Bounding Boxes on Card */}
                <div className="absolute top-6 left-6 w-20 h-24 border border-rose-500/80 bg-rose-500/10 rounded-sm pointer-events-none">
                  <div className="absolute -top-3.5 left-0 px-1 py-0.2 bg-rose-600 text-white text-[8px] font-mono font-bold rounded">
                    person: 0.94
                  </div>
                </div>
                <div className="absolute bottom-16 right-8 w-28 h-16 border border-amber-500/80 bg-amber-500/10 rounded-sm pointer-events-none">
                  <div className="absolute -top-3.5 left-0 px-1 py-0.2 bg-amber-600 text-white text-[8px] font-mono font-bold rounded">
                    vehicle: 0.89
                  </div>
                </div>

                <div className="absolute bottom-4 left-4 right-4">
                  <span className="text-[10px] uppercase tracking-widest text-rose-400 font-semibold px-2 py-0.5 rounded bg-rose-950/60 border border-rose-800/40">
                    THREAT DETECTION
                  </span>
                  <h3 className="text-white font-medium text-sm mt-1">
                    Intruder & Vehicle Alerts
                  </h3>
                </div>
              </div>

              {/* Floating Glass Card (Replaces Trip Summary) */}
              <div className="absolute top-1/2 -translate-y-1/2 -right-2 sm:-right-4 md:-right-10 z-20 glass-card rounded-2xl p-4 sm:p-5 shadow-2xl min-w-[220px] sm:min-w-[250px] border border-white/10">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-rose-500/20 text-rose-400 flex items-center justify-center">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-semibold text-white tracking-tight">Threat Alert</span>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/30 animate-pulse font-medium">
                    Live
                  </span>
                </div>

                <p className="text-xs font-semibold text-neutral-100">Unauthorized Person Detected</p>
                <p className="text-[11px] text-neutral-400 mt-0.5">Camera Node 07 · Restricted Zone B</p>

                <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] text-neutral-400 block">Confidence</span>
                    <span className="text-sm font-bold text-rose-400">94%</span>
                  </div>
                  <button
                    onClick={onOpenApp}
                    className="text-[11px] font-medium text-blue-400 hover:text-blue-300 flex items-center gap-1 transition-colors"
                  >
                    View on Map
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Rotating Circular Text Badge */}
              <div className="absolute -bottom-8 -right-8 sm:-bottom-10 sm:-right-10 z-10 w-28 h-28 pointer-events-none select-none">
                <div className="relative w-full h-full flex items-center justify-center">
                  <svg
                    viewBox="0 0 100 100"
                    className="w-full h-full animate-[spin_10s_linear_infinite]"
                  >
                    <path
                      id="heroTextPath"
                      d="M 50, 50 m -37, 0 a 37,37 0 1,1 74,0 a 37,37 0 1,1 -74,0"
                      fill="none"
                    />
                    <text className="text-[8.5px] uppercase tracking-[2.8px] fill-neutral-400 font-medium">
                      <textPath href="#heroTextPath" startOffset="0%">
                        • EDGE AI • ANTI-POACHING • RE-ID 
                      </textPath>
                    </text>
                  </svg>
                  <div className="absolute inset-0 m-auto w-9 h-9 rounded-full bg-neutral-900 border border-white/10 flex items-center justify-center text-white shadow-lg">
                    <PawPrint className="w-4 h-4 text-emerald-400" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3 - HOW IT WORKS (4 STEP CARDS) */}
      <section id="how-it-works" className="py-24 border-t border-neutral-900 max-w-6xl mx-auto px-4 sm:px-6">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <span className="text-xs uppercase tracking-widest text-emerald-400 font-semibold px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20">
            Pipeline Architecture
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white mt-3">
            From Camera Shutter to Ranger Dispatch in &lt;1s
          </h2>
          <p className="text-neutral-400 text-sm mt-3 leading-relaxed">
            Engineered for edge deployment in low-power, zero-connectivity jungle reserves with decentralized LoRa mesh networking.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {/* Step 1 */}
          <div className="glass-card rounded-2xl p-6 transition-all duration-300 hover:border-neutral-700 group relative">
            <div className="text-[10px] font-mono text-emerald-400 font-bold uppercase tracking-wider mb-4">
              Step 01
            </div>
            <div className="w-12 h-12 bg-neutral-900 rounded-xl flex items-center justify-center mb-5 group-hover:scale-110 transition-transform border border-white/5">
              <Camera className="w-6 h-6 text-blue-400" />
            </div>
            <h3 className="text-base font-semibold text-white mb-2">
              PIR Motion Capture
            </h3>
            <p className="text-neutral-400 text-xs leading-relaxed">
              Passive infrared sensors wake the edge camera in 8ms, capturing high-resolution 4K frames across daylight or 850nm night IR.
            </p>
          </div>

          {/* Step 2 */}
          <div className="glass-card rounded-2xl p-6 transition-all duration-300 hover:border-neutral-700 group relative">
            <div className="text-[10px] font-mono text-purple-400 font-bold uppercase tracking-wider mb-4">
              Step 02
            </div>
            <div className="w-12 h-12 bg-neutral-900 rounded-xl flex items-center justify-center mb-5 group-hover:scale-110 transition-transform border border-white/5">
              <Sparkles className="w-6 h-6 text-purple-400" />
            </div>
            <h3 className="text-base font-semibold text-white mb-2">
              OpenCV CLAHE Preprocess
            </h3>
            <p className="text-neutral-400 text-xs leading-relaxed">
              Contrast-Limited Adaptive Histogram Equalization standardizes unpredictable night illumination and strips away thermal haze.
            </p>
          </div>

          {/* Step 3 */}
          <div className="glass-card rounded-2xl p-6 transition-all duration-300 hover:border-neutral-700 group relative">
            <div className="text-[10px] font-mono text-amber-400 font-bold uppercase tracking-wider mb-4">
              Step 03
            </div>
            <div className="w-12 h-12 bg-neutral-900 rounded-xl flex items-center justify-center mb-5 group-hover:scale-110 transition-transform border border-white/5">
              <Cpu className="w-6 h-6 text-amber-400" />
            </div>
            <h3 className="text-base font-semibold text-white mb-2">
              YOLOv8 Edge Detect
            </h3>
            <p className="text-neutral-400 text-xs leading-relaxed">
              Optimized tensor models localize species, humans, and unauthorized vehicles in &lt;38ms with normalized bounding coordinates.
            </p>
          </div>

          {/* Step 4 */}
          <div className="glass-card rounded-2xl p-6 transition-all duration-300 hover:border-neutral-700 group relative">
            <div className="text-[10px] font-mono text-rose-400 font-bold uppercase tracking-wider mb-4">
              Step 04
            </div>
            <div className="w-12 h-12 bg-neutral-900 rounded-xl flex items-center justify-center mb-5 group-hover:scale-110 transition-transform border border-white/5">
              <ShieldAlert className="w-6 h-6 text-rose-400" />
            </div>
            <h3 className="text-base font-semibold text-white mb-2">
              Siamese Re-ID & Threat Alert
            </h3>
            <p className="text-neutral-400 text-xs leading-relaxed">
              128-d deep metric embeddings re-identify coat patterns. If human or vehicle intrusion is detected, encrypted alerts dispatch instantly.
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 4 - LIVE DASHBOARD & RADAR PREVIEW */}
      <section id="live-preview" className="py-20 border-t border-neutral-900 max-w-6xl mx-auto px-4 sm:px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-12 gap-4">
          <div>
            <span className="text-xs uppercase tracking-widest text-blue-400 font-semibold px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/20">
              Tactical Surveillance Radar
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white mt-3">
              Live Field Node Telemetry
            </h2>
          </div>
          <button
            onClick={onOpenApp}
            className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-400 hover:text-emerald-300 px-4 py-2 rounded-xl bg-emerald-950/40 border border-emerald-800/40 transition-colors w-fit"
          >
            <Activity className="w-4 h-4 animate-pulse" />
            Launch Full Interactive Console →
          </button>
        </div>

        {/* Dashboard Preview Box */}
        <div className="glass-card rounded-[2rem] p-6 sm:p-8 border border-white/10 shadow-2xl relative overflow-hidden bg-neutral-950/80">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Tactical Grid Map (col-span-7) */}
            <div className="lg:col-span-7 rounded-2xl bg-neutral-900/90 border border-neutral-800 p-5 relative overflow-hidden">
              <div className="flex items-center justify-between mb-4 border-b border-neutral-800 pb-3">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
                  <span className="text-xs font-mono font-bold text-white uppercase tracking-wider">
                    Sector Grid: Reserve Perimeter B
                  </span>
                </div>
                <span className="text-[11px] font-mono text-neutral-400">
                  4 Active Nodes · Latency 24ms
                </span>
              </div>

              {/* Stylized Tactical Radar Map */}
              <div className="h-64 sm:h-72 w-full rounded-xl bg-neutral-950 relative border border-neutral-800/80 flex items-center justify-center overflow-hidden">
                {/* Grid Overlay */}
                <div className="absolute inset-0 bg-[linear-gradient(to_right,#1f29371a_1px,transparent_1px),linear-gradient(to_bottom,#1f29371a_1px,transparent_1px)] bg-[size:24px_24px]"></div>
                
                {/* Radar Concentric Rings */}
                <div className="absolute w-44 h-44 rounded-full border border-emerald-500/10 pointer-events-none"></div>
                <div className="absolute w-64 h-64 rounded-full border border-emerald-500/5 pointer-events-none"></div>

                {/* Node 01: Sighting */}
                <button
                  onClick={() => setSelectedNode('Node 01')}
                  className={`absolute top-12 left-16 group flex flex-col items-center ${selectedNode === 'Node 01' ? 'scale-110' : ''}`}
                >
                  <div className="w-7 h-7 rounded-full bg-emerald-500/20 border border-emerald-400 flex items-center justify-center text-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.5)]">
                    <PawPrint className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-[9px] font-mono text-emerald-300 mt-1 px-1.5 py-0.5 rounded bg-black/80 border border-emerald-900">
                    Node 01 (Tiger T-014)
                  </span>
                </button>

                {/* Node 04: Elephant */}
                <button
                  onClick={() => setSelectedNode('Node 04')}
                  className={`absolute bottom-14 left-28 group flex flex-col items-center ${selectedNode === 'Node 04' ? 'scale-110' : ''}`}
                >
                  <div className="w-7 h-7 rounded-full bg-blue-500/20 border border-blue-400 flex items-center justify-center text-blue-300 shadow-[0_0_15px_rgba(59,130,246,0.5)]">
                    <Camera className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-[9px] font-mono text-blue-300 mt-1 px-1.5 py-0.5 rounded bg-black/80 border border-blue-900">
                    Node 04 (ELP-003)
                  </span>
                </button>

                {/* Node 07: THREAT ALERT */}
                <button
                  onClick={() => setSelectedNode('Node 07')}
                  className={`absolute top-20 right-20 group flex flex-col items-center animate-bounce ${selectedNode === 'Node 07' ? 'scale-110' : ''}`}
                >
                  <div className="w-8 h-8 rounded-full bg-rose-500/30 border-2 border-rose-500 flex items-center justify-center text-rose-300 shadow-[0_0_25px_rgba(244,63,94,0.8)]">
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                  </div>
                  <span className="text-[9px] font-mono text-rose-300 mt-1 px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-700 font-bold">
                    Node 07 (🚨 INTRUDER)
                  </span>
                </button>

                {/* Node 12: Normal */}
                <button
                  onClick={() => setSelectedNode('Node 12')}
                  className={`absolute bottom-10 right-14 group flex flex-col items-center ${selectedNode === 'Node 12' ? 'scale-110' : ''}`}
                >
                  <div className="w-6 h-6 rounded-full bg-neutral-800 border border-neutral-600 flex items-center justify-center text-neutral-400">
                    <Radio className="w-3 h-3" />
                  </div>
                  <span className="text-[9px] font-mono text-neutral-400 mt-1 px-1.5 py-0.5 rounded bg-black/80 border border-neutral-800">
                    Node 12 (Standby)
                  </span>
                </button>
              </div>

              {/* Status Footer */}
              <div className="mt-3 flex items-center justify-between text-[11px] text-neutral-400 font-mono">
                <span>Selected: <strong className="text-white">{selectedNode}</strong></span>
                <span className="text-emerald-400">LoRa Mesh Protocol: 868MHz Active</span>
              </div>
            </div>

            {/* Recent Events Feed (col-span-5) */}
            <div className="lg:col-span-5 flex flex-col gap-3">
              <div className="flex items-center justify-between pb-2">
                <span className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
                  <Activity className="w-3.5 h-3.5 text-blue-400" />
                  Recent Edge Telemetry
                </span>
                <span className="text-[10px] text-neutral-400">Real-time Stream</span>
              </div>

              {/* Feed Card 1 - High Threat */}
              <div className="p-3.5 rounded-xl bg-rose-950/20 border border-rose-500/40 flex items-start gap-3">
                <div className="w-7 h-7 rounded-lg bg-rose-500/20 text-rose-400 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-rose-300">Intrusion Alert (Person)</span>
                    <span className="text-[10px] font-mono text-rose-400 font-semibold">2m ago</span>
                  </div>
                  <p className="text-[11px] text-neutral-300 mt-0.5">Camera Node 07 · Zone B Perimeter</p>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-900/60 text-rose-200 border border-rose-700/50">
                      HIGH THREAT
                    </span>
                    <span className="text-[9px] text-neutral-400 font-mono">Conf: 94%</span>
                  </div>
                </div>
              </div>

              {/* Feed Card 2 - Tiger Sighting */}
              <div className="p-3.5 rounded-xl bg-emerald-950/20 border border-emerald-500/30 flex items-start gap-3">
                <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <PawPrint className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-300">Tiger Re-ID Sighting</span>
                    <span className="text-[10px] font-mono text-emerald-400">14m ago</span>
                  </div>
                  <p className="text-[11px] text-neutral-300 mt-0.5">Identified: Tiger T-014 (Sim: 0.95)</p>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-900/60 text-emerald-200 border border-emerald-700/50">
                      RE-ID MATCH
                    </span>
                    <span className="text-[9px] text-neutral-400 font-mono">Camera 02 · East Gate</span>
                  </div>
                </div>
              </div>

              {/* Feed Card 3 - Elephant Herd */}
              <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 flex items-start gap-3">
                <div className="w-7 h-7 rounded-lg bg-blue-500/20 text-blue-400 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Camera className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-neutral-200">Elephant Monitored</span>
                    <span className="text-[10px] font-mono text-neutral-400">1h ago</span>
                  </div>
                  <p className="text-[11px] text-neutral-400 mt-0.5">Identified: ELP-003 · Resident Herd</p>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-neutral-800 text-neutral-300 border border-neutral-700">
                      ROUTINE PATROL
                    </span>
                    <span className="text-[9px] text-neutral-500 font-mono">Waterhole 04</span>
                  </div>
                </div>
              </div>

              {/* Action Button */}
              <button
                onClick={onOpenApp}
                className="w-full mt-2 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-lg transition-colors flex items-center justify-center gap-2"
              >
                Enter Ranger Command Center
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 5 - TECH STACK STRIP */}
      <section id="tech-stack" className="py-14 border-y border-neutral-900 bg-neutral-950/60">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <p className="text-center text-[11px] uppercase tracking-[3px] text-neutral-500 font-semibold mb-8">
            Engineered with Production-Grade Deep Learning & Edge Frameworks
          </p>
          <div className="flex flex-wrap items-center justify-center gap-6 sm:gap-10 text-xs font-mono font-semibold tracking-wider text-neutral-400">
            <div className="glass-card px-4 py-2 rounded-xl flex items-center gap-2 hover:text-white hover:border-neutral-700 transition-colors">
              <span className="w-2 h-2 rounded-full bg-orange-400"></span>
              PyTorch
            </div>
            <div className="glass-card px-4 py-2 rounded-xl flex items-center gap-2 hover:text-white hover:border-neutral-700 transition-colors">
              <span className="w-2 h-2 rounded-full bg-blue-400"></span>
              OpenCV CLAHE
            </div>
            <div className="glass-card px-4 py-2 rounded-xl flex items-center gap-2 hover:text-white hover:border-neutral-700 transition-colors">
              <span className="w-2 h-2 rounded-full bg-yellow-400"></span>
              Ultralytics YOLOv8
            </div>
            <div className="glass-card px-4 py-2 rounded-xl flex items-center gap-2 hover:text-white hover:border-neutral-700 transition-colors">
              <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              NVIDIA Jetson Nano
            </div>
            <div className="glass-card px-4 py-2 rounded-xl flex items-center gap-2 hover:text-white hover:border-neutral-700 transition-colors">
              <span className="w-2 h-2 rounded-full bg-green-500"></span>
              MongoDB
            </div>
            <div className="glass-card px-4 py-2 rounded-xl flex items-center gap-2 hover:text-white hover:border-neutral-700 transition-colors">
              <span className="w-2 h-2 rounded-full bg-neutral-300"></span>
              Express.js
            </div>
            <div className="glass-card px-4 py-2 rounded-xl flex items-center gap-2 hover:text-white hover:border-neutral-700 transition-colors">
              <span className="w-2 h-2 rounded-full bg-cyan-400"></span>
              React 19
            </div>
            <div className="glass-card px-4 py-2 rounded-xl flex items-center gap-2 hover:text-white hover:border-neutral-700 transition-colors">
              <span className="w-2 h-2 rounded-full bg-lime-400"></span>
              Node.js
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 6 - SIMPLE PRODUCT FOOTER (NO COLLEGE/COURSE MENTIONS) */}
      <footer className="border-t border-neutral-900 bg-neutral-950">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-8 pb-10 border-b border-neutral-900">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-neutral-950 shadow-md">
                <ShieldCheck className="w-4 h-4 text-neutral-950" />
              </div>
              <div>
                <span className="font-bold text-sm text-white tracking-tight block">EcoVision</span>
                <span className="text-xs text-neutral-500">Endangered Wildlife Re-ID & Edge Poaching Detection</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-xs text-neutral-400">
              <a href="#live-preview" className="hover:text-white transition-colors">Live Monitor</a>
              <a href="#how-it-works" className="hover:text-white transition-colors">Re-ID Catalog</a>
              <a href="#live-preview" className="hover:text-white transition-colors">Threat Protocols</a>
              <a href="#tech-stack" className="hover:text-white transition-colors">Pipeline Architecture</a>
              <button onClick={onOpenApp} className="text-blue-400 hover:text-blue-300 font-medium">
                Open Dashboard →
              </button>
            </div>
          </div>

          <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-neutral-500">
            <p>EcoVision © 2026. All rights reserved.</p>
            <div className="flex items-center gap-6">
              <span>Autonomous Edge Intelligence</span>
              <span>•</span>
              <span>Non-Invasive Wildlife Monitoring</span>
            </div>
          </div>
        </div>
      </footer>

      {/* SECTION 7 - WATCH DEMO MODAL */}
      {isVideoModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="relative w-full max-w-4xl glass-card rounded-[2rem] p-4 sm:p-6 overflow-hidden border border-white/10 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-semibold text-white">
                  EcoVision Edge Inference Demo · Siberian Tiger Re-ID
                </span>
              </div>
              <button
                onClick={() => setIsVideoModalOpen(false)}
                className="w-8 h-8 rounded-full bg-neutral-900 border border-white/10 flex items-center justify-center text-neutral-300 hover:text-white"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Video Container with Tactical HUD */}
            <div className="aspect-video w-full rounded-2xl overflow-hidden bg-neutral-900 relative">
              <video
                src="/sample_videos/siberian_tiger_clip.mp4"
                controls
                autoPlay
                className="w-full h-full object-cover"
              />

              {/* Live HUD Overlay */}
              <div className="absolute top-4 left-4 pointer-events-none flex flex-col gap-1">
                <span className="px-2 py-1 rounded bg-black/75 border border-emerald-500/50 text-[10px] font-mono text-emerald-300 flex items-center gap-1.5 w-fit">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                  MODEL: YOLOv8n + Siamese Triplet
                </span>
                <span className="px-2 py-0.5 rounded bg-black/60 text-[9px] font-mono text-neutral-300 w-fit">
                  INFERENCE: 34ms · RE-ID CONF: 95%
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default LandingPage;
