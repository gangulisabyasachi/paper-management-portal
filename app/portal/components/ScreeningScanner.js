'use client';

import { useEffect, useState } from 'react';

const SCAN_STAGES = [
  { atSec: 0, label: 'Extracting & tokenizing manuscript structure in-memory...' },
  { atSec: 4, label: 'Analyzing neural & stylometric AI patterns (≤ 5% cap)...' },
  { atSec: 9, label: 'Cross-referencing OpenAlex & CrossRef scholarly indices...' },
  { atSec: 15, label: 'Checking Semantic Scholar & WISDOM Archive (≤ 7% cap)...' },
  { atSec: 20, label: 'Computing similarity matrix & finalizing verdict...' },
];

export default function ScreeningScanner({ fileName, durationMs = 25000 }) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const interval = setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 100);
    return () => clearInterval(interval);
  }, []);

  const elapsedSec = elapsedMs / 1000;
  const rawRatio = Math.min(1, elapsedMs / durationMs);
  const easedRatio = 1 - Math.pow(1 - rawRatio, 2.2);
  const progress = Math.min(99, Math.max(2, Math.round(easedRatio * 98 + (rawRatio >= 1 ? 1 : 0))));

  let activeStageIdx = 0;
  for (let i = 0; i < SCAN_STAGES.length; i++) {
    if (elapsedSec >= SCAN_STAGES[i].atSec) {
      activeStageIdx = i;
    }
  }

  return (
    <div
      style={{
        marginTop: '1.25rem',
        padding: '1.5rem',
        borderRadius: '14px',
        background: 'linear-gradient(135deg, var(--portal-surface, #ffffff) 0%, var(--portal-primary-soft, #eef2ff) 100%)',
        color: 'var(--portal-text-primary, #0f172a)',
        border: '1px solid #c7d2fe',
        boxShadow: 'var(--portal-shadow, 0 10px 25px -5px rgba(15, 23, 42, 0.06))',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <style>{`
        @keyframes wisdomScanBeam {
          0% { top: 8%; opacity: 0.9; }
          50% { top: 86%; opacity: 1; }
          100% { top: 8%; opacity: 0.9; }
        }
        @keyframes wisdomPulseDot {
          0% { transform: scale(0.9); opacity: 0.75; }
          50% { transform: scale(1.15); opacity: 1; }
          100% { transform: scale(0.9); opacity: 0.75; }
        }
        @keyframes wisdomShimmer {
          0% { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }
      `}</style>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'auto 1fr',
          gap: '1.35rem',
          alignItems: 'center',
        }}
      >
        {/* Left: Light-themed Document Laser Scanner */}
        <div
          style={{
            width: '88px',
            height: '112px',
            borderRadius: '12px',
            background: 'var(--portal-surface, #ffffff)',
            border: '1px solid var(--portal-border, #e2e8f0)',
            padding: '14px 12px',
            position: 'relative',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            boxShadow: '0 8px 20px -6px rgba(79, 70, 229, 0.18)',
          }}
        >
          <div style={{ height: '6px', width: '64%', borderRadius: '4px', background: '#cbd5e1' }} />
          <div style={{ height: '5px', width: '100%', borderRadius: '4px', background: '#e2e8f0' }} />
          <div style={{ height: '5px', width: '90%', borderRadius: '4px', background: '#e2e8f0' }} />
          <div style={{ height: '5px', width: '78%', borderRadius: '4px', background: '#e2e8f0' }} />
          <div style={{ height: '5px', width: '95%', borderRadius: '4px', background: '#e2e8f0' }} />
          <div style={{ height: '5px', width: '68%', borderRadius: '4px', background: '#e2e8f0' }} />
          <div style={{ height: '5px', width: '86%', borderRadius: '4px', background: '#e2e8f0' }} />

          {/* Sweeping indigo/violet scan beam */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              height: '3px',
              background: 'linear-gradient(90deg, transparent, var(--portal-primary, #4f46e5), var(--portal-accent, #7c3aed), transparent)',
              boxShadow: '0 0 10px 2px rgba(79, 70, 229, 0.45)',
              animation: 'wisdomScanBeam 2.4s ease-in-out infinite',
            }}
          />
        </div>

        {/* Right: Progress + Live Stage Checklist (No Timer) */}
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.75rem',
              flexWrap: 'wrap',
              marginBottom: '0.5rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
              <span
                style={{
                  width: '9px',
                  height: '9px',
                  borderRadius: '50%',
                  background: 'var(--portal-primary, #4f46e5)',
                  boxShadow: '0 0 0 4px rgba(79, 70, 229, 0.15)',
                  animation: 'wisdomPulseDot 1.4s ease-in-out infinite',
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontWeight: 700,
                  fontSize: '0.94rem',
                  color: 'var(--portal-text-primary, #0f172a)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                Screening Manuscript: {fileName || 'Document'}
              </span>
            </div>
            <span
              style={{
                fontSize: '0.82rem',
                fontWeight: 700,
                color: 'var(--portal-primary, #4f46e5)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {progress}%
            </span>
          </div>

          {/* Progress Bar */}
          <div
            style={{
              width: '100%',
              height: '8px',
              borderRadius: '999px',
              background: 'rgba(79, 70, 229, 0.12)',
              overflow: 'hidden',
              marginBottom: '0.9rem',
            }}
          >
            <div
              style={{
                width: `${progress}%`,
                height: '100%',
                borderRadius: '999px',
                background: 'linear-gradient(90deg, var(--portal-primary, #4f46e5), var(--portal-accent, #7c3aed), var(--portal-primary, #4f46e5))',
                backgroundSize: '200% 100%',
                animation: 'wisdomShimmer 2s linear infinite',
                transition: 'width 0.2s ease-out',
              }}
            />
          </div>

          {/* Stage Checklist */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            {SCAN_STAGES.map((stage, idx) => {
              const isDone = idx < activeStageIdx;
              const isActive = idx === activeStageIdx;
              return (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    fontSize: '0.8rem',
                    color: isDone
                      ? 'var(--portal-success, #059669)'
                      : isActive
                        ? 'var(--portal-primary, #4f46e5)'
                        : 'var(--portal-text-muted, #94a3b8)',
                    fontWeight: isActive || isDone ? 600 : 400,
                    transition: 'color 0.3s ease',
                  }}
                >
                  <span style={{ width: '14px', textAlign: 'center', flexShrink: 0 }}>
                    {isDone ? '✓' : isActive ? '◌' : '•'}
                  </span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {stage.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
