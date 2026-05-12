import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Box, 
  Lightbulb, 
  Ruler, 
  RotateCcw, 
  CheckCircle2, 
  Info, 
  Settings2,
  ChevronRight,
  ChevronLeft,
  X,
  Crosshair,
  Pencil,
  Minus
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import confetti from 'canvas-confetti';

/**
 * Utility for tailwind classes component with merge and conditional
 */
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// --- Constants & Types ---

const refractiveIndexAir = 1;
const refractiveIndexGlass = 1.5;

type Point = { x: number; y: number };
type Step = {
  id: number;
  title: string;
  description: string;
  isCompleted: boolean;
};

type Mark = {
  id: string;
  x: number;
  y: number;
  type: 'pencil' | 'target';
};

type Line = {
  id: string;
  start: Point;
  end: Point;
  color: string;
  isDashed?: boolean;
};

// --- Physics Utils ---

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

const rotatePoint = (point: Point, center: Point, angleDeg: number): Point => {
  const rad = toRad(angleDeg);
  const s = Math.sin(rad);
  const c = Math.cos(rad);
  const px = point.x - center.x;
  const py = point.y - center.y;
  const nx = px * c - py * s;
  const ny = px * s + py * c;
  return { x: nx + center.x, y: ny + center.y };
};

// --- Components ---

export default function App() {
  const [activeStep, setActiveStep] = useState(0);
  const [showIntro, setShowIntro] = useState(true);
  
  // Simulation State
  const [rayBoxPos, setRayBoxPos] = useState({ x: 100, y: 300 });
  const [rayBoxAngle, setRayBoxAngle] = useState(0);
  const [blockPos, setBlockPos] = useState({ x: 400, y: 150 });
  const [blockRotation, setBlockRotation] = useState(0);
  const [blockVisible, setBlockVisible] = useState(true);
  
  // Tools & Actions State
  const [marks, setMarks] = useState<Mark[]>([]);
  const [traces, setTraces] = useState<{ id: string; x: number; y: number; w: number; h: number }[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [tempLineStart, setTempLineStart] = useState<Point | null>(null);
  const [tool, setTool] = useState<'none' | 'pencil' | 'cross' | 'ruler' | 'protractor'>('none');
  const [protractorPos, setProtractorPos] = useState({ x: 200, y: 100 });
  const [protractorRotation, setProtractorRotation] = useState(0);
  const [rulerPos, setRulerPos] = useState({ x: 300, y: 100 });
  const [rulerRotation, setRulerRotation] = useState(0);
  
  // UI State
  const [steps, setSteps] = useState<Step[]>([
    { id: 0, title: "Set the Stage", description: "Place the glass block and use the 'Trace Block' button to draw its outline.", isCompleted: false },
    { id: 1, title: "Normal Line", description: "Remove the block. Use the pencil (two clicks) to draw a dashed normal line.", isCompleted: false },
    { id: 2, title: "Aim the Ray", description: "Replace the block. Position the ray box so the beam hits at the point of incidence.", isCompleted: false },
    { id: 3, title: "Mark the Path", description: "Use the 'Cross' tool to mark two points on the incident and emergent rays.", isCompleted: false },
    { id: 4, title: "Connect & Measure", description: "Remove block, connect your marks, and measure the angles i and r.", isCompleted: false },
  ]);

  const workbenchRef = useRef<HTMLDivElement>(null);

  // Optics Calculation
  const rayPath = useMemo(() => {
    const angle = toRad(rayBoxAngle);
    // Ray originates from the tip of the box (40px from its center)
    const boxCenter = { x: rayBoxPos.x + 40, y: rayBoxPos.y + 20 };
    const origin = {
      x: boxCenter.x + 40 * Math.cos(angle),
      y: boxCenter.y + 40 * Math.sin(angle)
    };

    const dir = { x: Math.cos(angle), y: Math.sin(angle) };
    const rayLength = 2000;
    const rayEnd = { x: origin.x + dir.x * rayLength, y: origin.y + dir.y * rayLength };

    // Block dimensions
    const blockWidth = 150;
    const blockHeight = 250;
    const b = {
      l: blockPos.x,
      r: blockPos.x + blockWidth,
      t: blockPos.y,
      b: blockPos.y + blockHeight
    };

    const intersect = (p1: Point, p2: Point, p3: Point, p4: Point): Point | null => {
      const den = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x);
      if (den === 0) return null;
      const t = ((p1.x - p3.x) * (p3.y - p4.y) - (p1.y - p3.y) * (p3.x - p4.x)) / den;
      const u = -((p1.x - p2.x) * (p1.y - p3.y) - (p1.y - p2.y) * (p1.x - p3.x)) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
        return { x: p1.x + t * (p2.x - p1.x), y: p1.y + t * (p2.y - p1.y) };
      }
      return null;
    };

    const edges = [
      { p1: { x: b.l, y: b.t }, p2: { x: b.l, y: b.b }, normalAngle: 0 },         // Left (Normal is 0 deg)
      { p1: { x: b.r, y: b.t }, p2: { x: b.r, y: b.b }, normalAngle: Math.PI },   // Right (Normal is 180 deg)
      { p1: { x: b.l, y: b.t }, p2: { x: b.r, y: b.t }, normalAngle: Math.PI/2 }, // Top (Normal is 90 deg)
      { p1: { x: b.l, y: b.b }, p2: { x: b.r, y: b.b }, normalAngle: -Math.PI/2 } // Bottom (Normal is -90 deg)
    ];

    // Air -> Block
    let entry: { pt: Point, normAngle: number } | null = null;
    let minDist = Infinity;
    edges.forEach(e => {
      const pt = intersect(origin, rayEnd, e.p1, e.p2);
      if (pt) {
        const d = Math.hypot(pt.x - origin.x, pt.y - origin.y);
        if (d < minDist) {
          minDist = d;
          entry = { pt, normAngle: e.normalAngle };
        }
      }
    });

    if (entry && blockVisible) {
      const entryPt = entry.pt;
      // Incidence relative to normal
      const thetaI = angle - entry.normAngle;
      // Snell: n1 sin i = n2 sin r
      const sinR = (refractiveIndexAir * Math.sin(thetaI)) / refractiveIndexGlass;
      
      if (Math.abs(sinR) <= 1) {
        const thetaR = Math.asin(sinR);
        const refractedAngle = entry.normAngle + thetaR;
        const refractedDir = { x: Math.cos(refractedAngle), y: Math.sin(refractedAngle) };
        const refractedEnd = { x: entryPt.x + refractedDir.x * 2000, y: entryPt.y + refractedDir.y * 2000 };

        // Block -> Air (Exit)
        let exit: { pt: Point, normAngle: number } | null = null;
        let minExDist = Infinity;
        edges.forEach(e => {
          const pt = intersect(entryPt, refractedEnd, e.p1, e.p2);
          if (pt && Math.hypot(pt.x - entryPt.x, pt.y - entryPt.y) > 1) {
            const d = Math.hypot(pt.x - entryPt.x, pt.y - entryPt.y);
            if (d < minExDist) {
              minExDist = d;
              exit = { pt, normAngle: e.normalAngle };
            }
          }
        });

        if (exit) {
          const exitPt = exit.pt;
          const thetaI2 = refractedAngle - (exit.normAngle + Math.PI);
          const sinR2 = (refractiveIndexGlass * Math.sin(thetaI2)) / refractiveIndexAir;
          
          if (Math.abs(sinR2) <= 1) {
            const thetaR2 = Math.asin(sinR2);
            const emergentAngle = (exit.normAngle + Math.PI) + thetaR2;
            return { origin, entryPoint: entryPt, exitPoint: exitPt, emergentAngle, end: rayEnd };
          }
        }
        return { origin, entryPoint: entryPt, exitPoint: null, emergentAngle: refractedAngle, end: rayEnd };
      }
    }

    return { origin, entryPoint: null, exitPoint: null, emergentAngle: angle, end: rayEnd };
  }, [rayBoxPos, rayBoxAngle, blockPos, blockVisible]);

  const [lineDashed, setLineDashed] = useState(false);

  const handleWorkbenchClick = (e: React.MouseEvent) => {
    if (!workbenchRef.current) return;
    const rect = workbenchRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (tool === 'cross') {
      setMarks(prev => [...prev, { id: Math.random().toString(), x, y, type: 'target' }]);
    } else if (tool === 'pencil') {
      if (!tempLineStart) {
        setTempLineStart({ x, y });
      } else {
        const newLine: Line = {
          id: Math.random().toString(),
          start: tempLineStart,
          end: { x, y },
          color: '#141414',
          isDashed: lineDashed
        };
        setLines(prev => [...prev, newLine]);
        setTempLineStart(null);
      }
    }
  };

  const traceBlock = () => {
    setTraces(prev => [...prev, { 
      id: Math.random().toString(), 
      x: blockPos.x, 
      y: blockPos.y, 
      w: 150, 
      h: 250 
    }]);
  };

  const clearMarks = () => {
    setMarks([]);
    setLines([]);
    setTraces([]);
    setTempLineStart(null);
  };

  const toggleStep = (id: number) => {
    setSteps(prev => prev.map(s => s.id === id ? { ...s, isCompleted: !s.isCompleted } : s));
    if (id === activeStep && activeStep < steps.length - 1) {
      setActiveStep(activeStep + 1);
    }
    
    const allCompleted = steps.every((s, i) => i === id ? !s.isCompleted : s.isCompleted);
    if (allCompleted && !steps[id].isCompleted) {
      confetti({
        particleCount: 150,
        spread: 70,
        origin: { y: 0.6 }
      });
    }
  };

  return (
    <div className="flex h-screen bg-[#E4E3E0] text-[#141414] font-sans overflow-hidden">
      {/* Sidebar - Instructions & Controls */}
      <aside className="w-80 h-full border-r border-[#141414] flex flex-col bg-[#F5F5F0]">
        <div className="p-6 border-bottom border-[#141414]">
          <h1 className="text-xl font-bold tracking-tight uppercase italic mb-1 font-serif">Refraction Lab</h1>
          <p className="text-[11px] opacity-60 font-mono tracking-widest uppercase">GCSE Physics Core Practical</p>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <section>
            <h2 className="text-[10px] font-bold uppercase tracking-widest opacity-50 mb-3 flex items-center">
              <ChevronRight className="w-3 h-3 mr-1" />
              Experiment Steps
            </h2>
            <div className="space-y-2">
              {steps.map((step) => (
                <button
                  key={step.id}
                  onClick={() => setActiveStep(step.id)}
                  className={cn(
                    "w-full p-3 text-left border transition-all duration-200 group relative",
                    activeStep === step.id ? "bg-[#141414] text-[#E4E3E0] border-[#141414]" : "bg-white border-[#141414]/10 hover:border-[#141414]/30"
                  )}
                >
                  <div className="flex items-start justify-between">
                    <span className="text-[10px] font-mono opacity-60 mb-1 block">Step 0{step.id + 1}</span>
                    <div 
                      onClick={(e) => { e.stopPropagation(); toggleStep(step.id); }}
                      className={cn(
                        "w-5 h-5 rounded-full border flex items-center justify-center transition-colors",
                        step.isCompleted ? "bg-green-500 border-green-500" : "border-[#141414]/20"
                      )}
                    >
                      {step.isCompleted && <CheckCircle2 className="w-3 h-3 text-white" />}
                    </div>
                  </div>
                  <h3 className="font-bold text-sm leading-tight">{step.title}</h3>
                  {activeStep === step.id && (
                    <motion.p 
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 0.7, height: 'auto' }}
                      className="text-[11px] mt-2 leading-relaxed"
                    >
                      {step.description}
                    </motion.p>
                  )}
                </button>
              ))}
            </div>
          </section>

          <section>
             <h2 className="text-[10px] font-bold uppercase tracking-widest opacity-50 mb-3 flex items-center">
              <ChevronRight className="w-3 h-3 mr-1" />
              Equipment & Tools
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <ToolButton 
                active={tool === 'cross'} 
                onClick={() => setTool(tool === 'cross' ? 'none' : 'cross')} 
                icon={<Crosshair className="w-4 h-4" />} 
                label="Cross Marker" 
              />
              <div className="flex flex-col space-y-1">
                <ToolButton 
                  active={tool === 'pencil'} 
                  onClick={() => setTool(tool === 'pencil' ? 'none' : 'pencil')} 
                  icon={<Pencil className="w-4 h-4" />} 
                  label="Draw Line" 
                />
                {tool === 'pencil' && (
                  <button 
                    onClick={() => setLineDashed(!lineDashed)}
                    className={cn(
                      "text-[8px] font-bold uppercase py-1 border border-[#141414]/20 rounded transition-colors",
                      lineDashed ? "bg-blue-500 text-white border-blue-500" : "bg-white text-[#141414] hover:bg-gray-100"
                    )}
                  >
                    {lineDashed ? "Dashed Mode ON" : "Set to Dashed"}
                  </button>
                )}
              </div>
              <ToolButton 
                active={false} 
                onClick={traceBlock} 
                icon={<Box className="w-4 h-4" />} 
                label="Trace Block" 
              />
              <ToolButton 
                active={blockVisible} 
                onClick={() => setBlockVisible(!blockVisible)} 
                icon={<Minus className="w-4 h-4" />} 
                label={blockVisible ? "Lift Block" : "Replace Block"} 
              />
              <ToolButton 
                active={tool === 'ruler'} 
                onClick={() => setTool(tool === 'ruler' ? 'none' : 'ruler')} 
                icon={<Ruler className="w-4 h-4" />} 
                label="Ruler" 
              />
              <ToolButton 
                active={tool === 'protractor'} 
                onClick={() => setTool(tool === 'protractor' ? 'none' : 'protractor')} 
                icon={<div className="w-4 h-2 border border-current rounded-t-full" />} 
                label="Protractor" 
              />
              <ToolButton 
                active={false} 
                onClick={clearMarks} 
                icon={<RotateCcw className="w-4 h-4" />} 
                label="Reset Paper" 
              />
            </div>
          </section>
        </div>

        <div className="p-4 border-t border-[#141414]/10">
          <div className="p-3 bg-[#141414] text-white rounded text-[11px]">
            <div className="flex items-center mb-2">
              <Lightbulb className="w-3 h-3 mr-2 text-yellow-400" />
              <span className="font-bold">Observations</span>
            </div>
            <p className="opacity-70 italic font-serif">"Light slows down and bends toward the normal line as it enters the glass (n=1.5)."</p>
          </div>
        </div>
      </aside>

      {/* Main Lab Bench */}
      <main className="flex-1 relative overflow-hidden bg-white" ref={workbenchRef} onClick={handleWorkbenchClick}>
        {/* Paper Grid Pattern */}
        <div 
          className="absolute inset-0 pointer-events-none opacity-[0.03]" 
          style={{ backgroundImage: 'radial-gradient(#141414 1px, transparent 1px)', backgroundSize: '20px 20px' }} 
        />

        {/* SVG Overlay for Rays and Static Drawings */}
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          {/* Incident Ray */}
          <line 
            x1={rayPath.origin.x} 
            y1={rayPath.origin.y} 
            x2={rayPath.entryPoint?.x ?? rayPath.end.x} 
            y2={rayPath.entryPoint?.y ?? rayPath.end.y} 
            stroke="#FF4444" 
            strokeWidth="2"
            strokeOpacity="0.8"
          />
          {/* Refracted Ray (Only if block is present) */}
          {rayPath.entryPoint && rayPath.exitPoint && blockVisible && (
            <line 
              x1={rayPath.entryPoint.x} 
              y1={rayPath.entryPoint.y} 
              x2={rayPath.exitPoint.x} 
              y2={rayPath.exitPoint.y} 
              stroke="#FF4444" 
              strokeWidth="2"
              strokeDasharray="4 2"
              strokeOpacity="0.6"
            />
          )}
          {/* Emergent Ray */}
          {rayPath.exitPoint && blockVisible && (
            <line 
              x1={rayPath.exitPoint.x} 
              y1={rayPath.exitPoint.y} 
              x2={rayPath.exitPoint.x + Math.cos(rayPath.emergentAngle) * 800} 
              y2={rayPath.exitPoint.y + Math.sin(rayPath.emergentAngle) * 800} 
              stroke="#FF4444" 
              strokeWidth="2"
              strokeOpacity="0.8"
            />
          )}

          {/* Student Drawings: Traces */}
          {traces.map(t => (
            <rect 
              key={t.id}
              x={t.x} 
              y={t.y} 
              width={t.w} 
              height={t.h} 
              fill="none" 
              stroke="#141414" 
              strokeWidth="1.5" 
              opacity="0.6"
            />
          ))}

          {/* Student Drawings: Manual Lines (Pencil Tool) */}
          {lines.map(line => (
            <line 
              key={line.id}
              x1={line.start.x}
              y1={line.start.y}
              x2={line.end.x}
              y2={line.end.y}
              stroke={line.color}
              strokeWidth="1.5"
              strokeDasharray={line.isDashed ? "5 5" : "none"}
            />
          ))}

          {/* Temporary line during drawing */}
          {tempLineStart && tool === 'pencil' && (
             <line 
              x1={tempLineStart.x}
              y1={tempLineStart.y}
              x2={rayPath.origin.x} // Just a placeholder, will be updated by mouse move if I added state for that, but keeping it simple
              stroke="#141414"
              strokeWidth="1"
              strokeDasharray="2 2"
              opacity="0.3"
             />
          )}

          {/* Marks (Crosses) */}
          {marks.map(mark => (
            <g key={mark.id} transform={`translate(${mark.x}, ${mark.y})`}>
              <line x1="-6" y1="-6" x2="6" y2="6" stroke="#141414" strokeWidth="1.5" />
              <line x1="6" y1="-6" x2="-6" y2="6" stroke="#141414" strokeWidth="1.5" />
            </g>
          ))}
        </svg>

        {/* Draggable Ray Box */}
        <motion.div
          drag
          dragMomentum={false}
          onDrag={(e, info) => {
            if (!workbenchRef.current) return;
             const rect = workbenchRef.current.getBoundingClientRect();
             setRayBoxPos({ x: info.point.x - rect.left - 40, y: info.point.y - rect.top - 20 });
          }}
          className="absolute cursor-grab active:cursor-grabbing z-20 group"
          style={{ x: rayBoxPos.x, y: rayBoxPos.y, rotate: rayBoxAngle }}
        >
          <div className="relative">
             <div className="w-20 h-10 bg-[#2A2A2A] rounded border-2 border-[#141414] shadow-lg flex items-center justify-end pr-2 overflow-hidden">
                <div className="w-2 h-6 bg-[#444] rounded-sm mr-2 border border-[#141414]/50" />
                <div className="absolute left-1 top-1 text-[7px] text-white font-mono opacity-50 uppercase">Ray Box</div>
                <div className="w-1 h-3 bg-[#FF4444] rounded-full animate-pulse shadow-[0_0_5px_#FF4444]" />
             </div>
          </div>
          {/* Angle Control Overlay - now separate to avoid dragging flip */}
          <div 
            className="mt-2 flex items-center space-x-2 bg-white/90 backdrop-blur-sm p-1 rounded border border-[#141414]/10 opacity-0 group-hover:opacity-100 transition-opacity"
            onPointerDown={e => e.stopPropagation()}
          >
            <input 
              type="range" 
              min="-45" 
              max="45" 
              value={rayBoxAngle} 
              onChange={(e) => setRayBoxAngle(parseInt(e.target.value))}
              className="w-20 accent-[#141414]"
            />
            <span className="text-[10px] font-mono">{rayBoxAngle}°</span>
          </div>
        </motion.div>

        {/* Optical Block */}
        <AnimatePresence>
          {blockVisible && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              drag
              dragMomentum={false}
              onDrag={(e, info) => {
                if (!workbenchRef.current) return;
                const rect = workbenchRef.current.getBoundingClientRect();
                setBlockPos({ x: info.point.x - rect.left - 75, y: info.point.y - rect.top - 125 });
              }}
              className="absolute z-10 cursor-grab active:cursor-grabbing"
              style={{ x: blockPos.x, y: blockPos.y }}
            >
              <div 
                className={cn(
                  "w-[150px] h-[250px] relative",
                  "bg-blue-100/30 backdrop-blur-[2px] border-2 border-blue-300/30 shadow-sm",
                  "flex items-center justify-center overflow-hidden"
                )}
              >
                <div className="absolute inset-0 bg-gradient-to-br from-white/10 to-transparent pointer-events-none" />
                <div className="text-[8px] font-mono text-blue-500/30 uppercase tracking-widest vertical-text select-none">
                  GLASS BLOCK
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Protractor Tool */}
        {tool === 'protractor' && (
          <motion.div
            drag
            dragMomentum={false}
            className="absolute z-30 cursor-crosshair group"
            style={{ x: protractorPos.x, y: protractorPos.y, rotate: protractorRotation }}
          >
            <div className="relative group/prot">
              {/* Semi-Circle Protractor SVG */}
              <svg width="240" height="120" viewBox="0 0 240 120" className="drop-shadow-xl overflow-visible">
                <path 
                  d="M 10,110 A 110,110 0 0,1 230,110 L 10,110 Z" 
                  fill="rgba(255, 255, 255, 0.4)" 
                  stroke="#141414" 
                  strokeWidth="1"
                  className="backdrop-blur-[1px]"
                />
                {/* Center marker */}
                <circle cx="120" cy="110" r="3" fill="#141414" />
                {/* Degree markings */}
                {Array.from({ length: 19 }).map((_, i) => {
                  const angle = i * 10;
                  const rad = toRad(angle - 180);
                  const x1 = 120 + Math.cos(rad) * 110;
                  const y1 = 110 + Math.sin(rad) * 110;
                  const x2 = 120 + Math.cos(rad) * 100;
                  const y2 = 110 + Math.sin(rad) * 100;
                  return (
                    <g key={angle}>
                      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#141414" strokeWidth="1" />
                      {angle % 20 === 0 && (
                        <text 
                          x={120 + Math.cos(rad) * 90} 
                          y={110 + Math.sin(rad) * 90} 
                          fontSize="8" 
                          textAnchor="middle" 
                          className="font-mono fill-[#141414]"
                          transform={`rotate(${angle - 90}, ${120 + Math.cos(rad) * 90}, ${110 + Math.sin(rad) * 90})`}
                        >
                          {180 - angle}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
              {/* Tool Controls */}
              <div className="absolute -bottom-10 left-12 flex space-x-2 bg-white p-1 rounded border border-[#141414] shadow-sm opacity-0 group-hover:opacity-100 transition-opacity">
                 <button onClick={() => setProtractorRotation(r => r - 45)} className="p-1 hover:bg-[#141414] hover:text-white rounded"><RotateCcw className="w-3 h-3 hover:scale-110" /></button>
                 <button onClick={() => setTool('none')} className="p-1 hover:bg-red-500 hover:text-white rounded"><X className="w-3 h-3" /></button>
              </div>
            </div>
          </motion.div>
        )}

        {/* Ruler Tool */}
        {tool === 'ruler' && (
          <motion.div
            drag
            dragMomentum={false}
            className="absolute z-30 cursor-crosshair group"
            style={{ x: rulerPos.x, y: rulerPos.y, rotate: rulerRotation }}
          >
            <div className="relative">
              <div className="w-[400px] h-10 bg-white/40 backdrop-blur-[1px] border border-[#141414] relative flex items-end px-2 pb-1 shadow-lg">
                <div className="absolute top-1 left-2 text-[8px] font-mono opacity-50">30CM PRECISION RULER</div>
                {Array.from({ length: 31 }).map((_, i) => (
                  <div key={i} className="flex-1 flex flex-col items-center">
                    <div className={cn("w-px bg-[#141414]", i % 10 === 0 ? "h-4" : i % 5 === 0 ? "h-3" : "h-2")} />
                    {i % 5 === 0 && <span className="text-[8px] font-mono mt-1">{i}</span>}
                  </div>
                ))}
              </div>
              <div className="absolute -bottom-10 left-1/2 -translate-x-1/2 flex space-x-2 bg-white p-1 rounded border border-[#141414] shadow-sm opacity-0 group-hover:opacity-100 transition-opacity">
                 <button onClick={() => setRulerRotation(r => r - 45)} className="p-1 hover:bg-[#141414] hover:text-white rounded"><RotateCcw className="w-3 h-3 hover:scale-110" /></button>
                 <button onClick={() => setTool('none')} className="p-1 hover:bg-red-500 hover:text-white rounded"><X className="w-3 h-3" /></button>
              </div>
            </div>
          </motion.div>
        )}

        {/* Context Hint */}
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-white/90 backdrop-blur-md px-6 py-3 border border-[#141414] shadow-2xl rounded-full flex items-center space-x-4 z-40 pointer-events-none select-none">
          <div className="flex items-center space-x-2">
            <span className="text-[10px] font-bold uppercase tracking-widest text-blue-600">Tip</span>
            <p className="text-xs font-medium">
              {activeStep === 0 && "Drag the block and click 'Set the Stage' once centered."}
              {activeStep === 1 && "Move the block aside and draw the normal using the protractor."}
              {activeStep === 2 && "Position the ray box beam to hit the center of the block side."}
              {activeStep === 3 && "Use the pencil to mark two points along each ray."}
              {activeStep === 4 && "Measure the angles using the protractor."}
            </p>
          </div>
        </div>
      </main>

      {/* Intro Modal */}
      <AnimatePresence>
        {showIntro && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-[#141414]/60 backdrop-blur-sm"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              className="bg-white max-w-xl w-full border-2 border-[#141414] shadow-[12px_12px_0px_#141414] p-8"
            >
              <div className="flex items-start justify-between mb-6">
                <div>
                  <h1 className="text-3xl font-bold font-serif italic italic mb-1 uppercase tracking-tight">Refraction Practical</h1>
                  <p className="text-xs font-mono opacity-50 uppercase">Student Lab Manual v1.0</p>
                </div>
                <div className="p-3 bg-[#141414] text-white">
                  <Box className="w-8 h-8" />
                </div>
              </div>
              
              <div className="space-y-4 mb-8 text-sm leading-relaxed">
                <p>Welcome to the virtual optics lab. Today you will investigate how light behaves when passing from air into a glass block.</p>
                <div className="grid grid-cols-2 gap-4 bg-[#F5F5F0] p-4 border border-[#141414]/10">
                  <div>
                    <h4 className="text-[10px] font-bold uppercase mb-2">Learning Objectives</h4>
                    <ul className="text-[11px] space-y-1">
                      <li className="flex items-center"><ChevronRight className="w-3 h-3 mr-1 text-green-500" /> Measure angles of incidence & refraction</li>
                      <li className="flex items-center"><ChevronRight className="w-3 h-3 mr-1 text-green-500" /> Observe bending toward the normal</li>
                    </ul>
                  </div>
                  <div>
                    <h4 className="text-[10px] font-bold uppercase mb-2">Equipment</h4>
                    <p className="text-[11px]">Ray box, rectangular glass block, protractor, precision pencil.</p>
                  </div>
                </div>
              </div>

              <button 
                onClick={() => setShowIntro(false)}
                className="w-full bg-[#141414] text-white py-4 font-bold uppercase tracking-widest hover:bg-[#2A2A2A] transition-colors flex items-center justify-center"
              >
                Start Practical
                <ChevronRight className="w-4 h-4 ml-2" />
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <style dangerouslySetInnerHTML={{ __html: `
        .vertical-text {
          writing-mode: vertical-rl;
          transform: rotate(180deg);
        }
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Playfair+Display:ital,wght@0,700;1,700&display=swap');
      `}} />
    </div>
  );
}

function ToolButton({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex flex-col items-center justify-center p-3 border transition-all relative overflow-hidden",
        active ? "bg-[#141414] text-[#E4E3E0] border-[#141414]" : "bg-white border-[#141414]/10 hover:border-[#141414]/40"
      )}
    >
      {icon}
      <span className="text-[9px] font-bold uppercase tracking-tighter mt-1">{label}</span>
      {active && (
        <motion.div 
          layoutId="active-pill"
          className="absolute -right-1 -top-1 w-2 h-2 bg-yellow-400 rounded-full"
        />
      )}
    </button>
  );
}
