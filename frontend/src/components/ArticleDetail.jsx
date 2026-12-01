import { summarizeArticle, HAS_BACKEND } from '../lib/api';
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, ExternalLink, Sparkles, X, ChevronLeft, ChevronRight } from 'lucide-react';

const SOURCE_COLORS = {
  'Times of India': '#ef4444',
  'The Hindu': '#3b82f6',
  'Hindustan Times': '#f97316',
  'Economic Times': '#22c55e',
  'Indian Express': '#a855f7',
  'Inc42': '#ec4899',
  'Lapaas Voice': '#06b6d4',
  'Analytics India Magazine': '#eab308',
  'Entrackr': '#14b8a6',
};

// Accent themes for the AI Summary box — user-switchable, persisted to localStorage.
const ACCENT_PRESETS = [
  { name: 'Indigo',  from: '#6366f1', to: '#8b5cf6' },
  { name: 'Sunset',  from: '#f97316', to: '#ef4444' },
  { name: 'Emerald', from: '#10b981', to: '#06b6d4' },
  { name: 'Rose',    from: '#ec4899', to: '#f43f5e' },
  { name: 'Amber',   from: '#f59e0b', to: '#eab308' },
  { name: 'Ocean',   from: '#3b82f6', to: '#06b6d4' },
];

const STOCK_IMAGES = [
  'https://images.unsplash.com/photo-1518770660439-4636190af475?w=1200&q=80',
  'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=1200&q=80',
  'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=1200&q=80',
  'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=1200&q=80',
  'https://images.unsplash.com/photo-1488590528505-98d2b5aba04b?w=1200&q=80',
  'https://images.unsplash.com/photo-1519389950473-47ba0277781c?w=1200&q=80',
];

function formatBullets(text, darkMode = false) {
  if (!text) return null;
  const color = darkMode ? '#e5e5e5' : '#000000';
  const lines = text.split('\n').map(l => l.trim()).filter(l => l);
  if (lines.length > 1 || text.startsWith('-') || text.startsWith('*')) {
    return (
      <ul style={{ paddingLeft: 22, margin: '8px 0 0', listStyleType: 'disc' }}>
        {lines.map((line, i) => (
          <li key={i} style={{ fontSize: 15, color, lineHeight: 1.7, marginBottom: i < lines.length - 1 ? 6 : 0 }}>
            {line.replace(/^[-*]\s*/, '')}
          </li>
        ))}
      </ul>
    );
  }
  return <p style={{ fontSize: 15, color, lineHeight: 1.7, marginTop: 8 }}>{text}</p>;
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  } catch { return dateStr; }
}

export default function ArticleDetail({ article, onBack, darkMode = false, showImage = true, onPrev, onNext, hasPrev, hasNext, currentIndex, total }) {
  const { title, summary, url, source, date, image_url } = article;
  const badgeColor = SOURCE_COLORS[source] || '#6366f1';
  const formattedDate = formatDate(date);
  const displayImage = image_url || STOCK_IMAGES[(title?.length || 0) % STOCK_IMAGES.length];

  const bg = darkMode ? '#080808' : '#ffffff';
  const cardBg = darkMode ? '#111111' : '#f9f9f9';
  const border = darkMode ? '#222' : '#e5e5e5';
  const textColor = darkMode ? '#ffffff' : '#0a0a0a';
  const mutedColor = darkMode ? '#888' : '#666';
  const subtleColor = darkMode ? '#555' : '#999';

  const [accentIdx, setAccentIdx] = useState(() => {
    try {
      const v = parseInt(localStorage.getItem('summaryAccent'), 10);
      return Number.isInteger(v) && v >= 0 && v < ACCENT_PRESETS.length ? v : 0;
    } catch { return 0; }
  });
  useEffect(() => {
    try { localStorage.setItem('summaryAccent', accentIdx); } catch { /* ignore */ }
  }, [accentIdx]);
  const accent = ACCENT_PRESETS[accentIdx];

  const hasDbSummary = summary && summary.what;
  const [summaryData, setSummaryData] = useState(hasDbSummary ? summary : null);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState('');
  const [showSummary, setShowSummary] = useState(!!hasDbSummary);

  const handleSummarize = async () => {
    if (summaryData) { setShowSummary(true); return; }
    setIsSummarizing(true);
    setSummaryError('');
    try {
      const data = await summarizeArticle({ url, title });
      if (data.success && data.summary) { setSummaryData(data.summary); setShowSummary(true); }
      else setSummaryError(data.message || 'Could not summarize.');
    } catch { setSummaryError('Summarization failed.'); }
    finally { setIsSummarizing(false); }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -16 }}
      transition={{ duration: 0.28 }}
      style={{ minHeight: '100vh', backgroundColor: bg, fontFamily: 'Inter, sans-serif' }}
    >
      {/* ── Top Nav ── */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 50,
        backgroundColor: bg,
        borderBottom: `1px solid ${border}`,
        padding: '0 16px',
        height: 56,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
        backdropFilter: 'blur(10px)',
      }}>
        {/* Left: Back button */}
        <button
          onClick={onBack}
          style={{
            display: 'flex', alignItems: 'center', gap: 8,
            padding: '7px 14px', borderRadius: 9,
            border: `1px solid ${border}`,
            backgroundColor: 'transparent',
            color: mutedColor, fontSize: 13, fontWeight: 500,
            cursor: 'pointer', fontFamily: 'Inter', transition: 'all 0.15s',
            whiteSpace: 'nowrap', flexShrink: 0,
          }}
          onMouseEnter={e => { e.currentTarget.style.color = textColor; e.currentTarget.style.borderColor = textColor; }}
          onMouseLeave={e => { e.currentTarget.style.color = mutedColor; e.currentTarget.style.borderColor = border; }}
        >
          <ArrowLeft size={14} />
          Back to feed
        </button>

        {/* Centre: position counter — only in single-view mode (Prev/Next moved to side arrows) */}
        {onPrev && onNext && (
          <span style={{ fontSize: 12, color: subtleColor, padding: '0 8px', whiteSpace: 'nowrap' }}>
            {currentIndex + 1} / {total}
          </span>
        )}

        {/* Right: Open original */}
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '7px 14px', borderRadius: 9,
            border: '1px solid #6366f1',
            backgroundColor: '#6366f115',
            color: '#6366f1', fontSize: 13, fontWeight: 500,
            textDecoration: 'none', cursor: 'pointer', transition: 'all 0.15s',
            whiteSpace: 'nowrap', flexShrink: 0,
          }}
          onMouseEnter={e => e.currentTarget.style.backgroundColor = '#6366f125'}
          onMouseLeave={e => e.currentTarget.style.backgroundColor = '#6366f115'}
        >
          Open original <ExternalLink size={12} />
        </a>
      </div>

      {/* ── Side Nav Arrows (single-view mode) ── */}
      {onPrev && onNext && (
        <>
          <button
            onClick={onPrev}
            disabled={!hasPrev}
            aria-label="Previous article"
            style={{
              position: 'fixed', top: '50%', left: 24, transform: 'translateY(-50%)', zIndex: 60,
              width: 48, height: 48, borderRadius: '50%',
              border: `1px solid ${border}`,
              backgroundColor: darkMode ? '#111111cc' : '#ffffffcc',
              backdropFilter: 'blur(8px)',
              color: hasPrev ? textColor : subtleColor,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: hasPrev ? 'pointer' : 'not-allowed', opacity: hasPrev ? 1 : 0.35,
              boxShadow: '0 4px 14px rgba(0,0,0,0.12)', transition: 'all 0.15s',
            }}
            onMouseEnter={e => { if (hasPrev) { e.currentTarget.style.borderColor = '#6366f1'; e.currentTarget.style.color = '#6366f1'; } }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = border; e.currentTarget.style.color = hasPrev ? textColor : subtleColor; }}
          >
            <ChevronLeft size={22} />
          </button>
          <button
            onClick={onNext}
            disabled={!hasNext}
            aria-label="Next article"
            style={{
              position: 'fixed', top: '50%', right: 24, transform: 'translateY(-50%)', zIndex: 60,
              width: 48, height: 48, borderRadius: '50%',
              border: `1px solid ${border}`,
              backgroundColor: darkMode ? '#111111cc' : '#ffffffcc',
              backdropFilter: 'blur(8px)',
              color: hasNext ? textColor : subtleColor,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: hasNext ? 'pointer' : 'not-allowed', opacity: hasNext ? 1 : 0.35,
              boxShadow: '0 4px 14px rgba(0,0,0,0.12)', transition: 'all 0.15s',
            }}
            onMouseEnter={e => { if (hasNext) { e.currentTarget.style.borderColor = '#6366f1'; e.currentTarget.style.color = '#6366f1'; } }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = border; e.currentTarget.style.color = hasNext ? textColor : subtleColor; }}
          >
            <ChevronRight size={22} />
          </button>
        </>
      )}

      {/* ── Hero Image ── */}
      {showImage && (
      <div style={{ position: 'relative', width: '100%', height: 420, overflow: 'hidden' }}>
        <img
          src={displayImage}
          alt={title}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          onError={e => { e.currentTarget.src = STOCK_IMAGES[0]; }}
        />
        {/* Strong gradient fade to background */}
        <div style={{
          position: 'absolute', bottom: 0, left: 0, right: 0, height: '65%',
          background: `linear-gradient(to bottom, transparent 0%, ${bg} 100%)`,
        }} />
        {/* Source badge */}
        <div style={{
          position: 'absolute', bottom: 24, left: 40,
          display: 'flex', alignItems: 'center', gap: 7,
          padding: '5px 14px', borderRadius: 999,
          backgroundColor: `${badgeColor}20`,
          border: `1px solid ${badgeColor}`,
        }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: badgeColor }} />
          <span style={{ fontSize: 11, fontWeight: 700, color: badgeColor, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            {source}
          </span>
        </div>
      </div>
      )}

      {/* ── Article Content ── */}
      <div style={{ maxWidth: 1080, margin: '0 auto', padding: showImage ? '0 24px 80px' : '32px 24px 80px' }}>

        {/* Source badge (shown when image is hidden) */}
        {!showImage && (
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 7,
            padding: '5px 14px', borderRadius: 999, marginBottom: 16,
            backgroundColor: `${badgeColor}20`,
            border: `1px solid ${badgeColor}`,
          }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: badgeColor }} />
            <span style={{ fontSize: 11, fontWeight: 700, color: badgeColor, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              {source}
            </span>
          </div>
        )}

        {/* Date */}
        {formattedDate && (
          <p style={{ fontSize: 13, color: subtleColor, marginBottom: 12 }}>{formattedDate}</p>
        )}

        {/* Title */}
        <h1 style={{
          fontSize: 36, fontWeight: 800, color: textColor,
          lineHeight: 1.25, letterSpacing: '-0.5px', marginBottom: 24,
          fontFamily: 'Inter, sans-serif',
        }}>
          {title}
        </h1>

        {/* AI Summary Card — gradient frame + colour aura */}
        <div style={{ position: 'relative', marginBottom: 40 }}>
          {/* Soft colour aura bleeding outside the box */}
          <div aria-hidden style={{
            position: 'absolute', inset: -24, borderRadius: 32, zIndex: 0,
            background: `radial-gradient(60% 60% at 25% 0%, ${accent.from}40, transparent 70%), radial-gradient(55% 55% at 100% 100%, ${accent.to}33, transparent 70%)`,
            filter: 'blur(26px)', pointerEvents: 'none',
          }} />

          {/* Gradient border frame */}
          <div style={{
            position: 'relative', zIndex: 1,
            borderRadius: 18, padding: 2,
            background: `linear-gradient(135deg, ${accent.from}, ${accent.to})`,
            boxShadow: `0 14px 44px ${accent.from}33`,
          }}>
            {/* Inner card */}
            <div style={{ backgroundColor: cardBg, borderRadius: 16, padding: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={15} color={accent.from} />
              <span style={{ fontSize: 13, fontWeight: 700, color: accent.from, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                AI Summary
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {/* Colour theme swatches */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {ACCENT_PRESETS.map((a, i) => (
                  <button
                    key={a.name}
                    onClick={() => setAccentIdx(i)}
                    title={a.name}
                    aria-label={`${a.name} theme`}
                    style={{
                      width: 18, height: 18, borderRadius: '50%', padding: 0, cursor: 'pointer',
                      background: `linear-gradient(135deg, ${a.from}, ${a.to})`,
                      border: accentIdx === i ? `2px solid ${textColor}` : '2px solid transparent',
                      boxShadow: accentIdx === i ? `0 0 0 2px ${a.from}66` : 'none',
                      transition: 'transform 0.15s, box-shadow 0.15s',
                    }}
                    onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.18)'; }}
                    onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)'; }}
                  />
                ))}
              </div>

              {!showSummary && !isSummarizing && HAS_BACKEND && (
                <button
                  onClick={handleSummarize}
                  style={{
                    padding: '6px 14px', borderRadius: 8,
                    border: `1px solid ${accent.from}`,
                    backgroundColor: `${accent.from}15`, color: accent.from,
                    fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter',
                  }}
                >
                  Generate Summary
                </button>
              )}
              {showSummary && summaryData && (
                <button onClick={() => setShowSummary(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: subtleColor, display: 'flex' }}>
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <AnimatePresence mode="wait">
            {isSummarizing && (
              <motion.div key="skel" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {[['40%', 14], ['90%', 20], ['70%', 20], ['35%', 14], ['85%', 40]].map(([w, h], i) => (
                    <div key={i} className="skeleton" style={{ width: w, height: h, borderRadius: 6 }} />
                  ))}
                </div>
              </motion.div>
            )}
            {showSummary && summaryData && (
              <motion.div key="summary" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                  {[
                    { icon: '📌', label: 'What is the news?', content: summaryData.what, isText: true },
                    { icon: '🔍', label: 'Why / How?', content: summaryData.why_how, isText: false },
                    { icon: '✅', label: 'Conclusion', content: summaryData.conclusion, isText: true },
                  ].map(({ icon, label, content, isText }, i, arr) => (
                    <div key={label}>
                      <p style={{ fontSize: 13, fontWeight: 700, color: textColor, marginBottom: 4 }}>{icon} {label}</p>
                      {isText
                        ? <p style={{ fontSize: 15, color: darkMode ? '#e5e5e5' : '#000000', lineHeight: 1.7 }}>{content}</p>
                        : formatBullets(content, darkMode)
                      }
                      {i < arr.length - 1 && <div style={{ height: 1, backgroundColor: border, marginTop: 18 }} />}
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
            {!showSummary && !isSummarizing && (
              <motion.p key="prompt" initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ fontSize: 14, color: mutedColor }}>
                Click "Generate Summary" to get an AI-powered breakdown of this article.
              </motion.p>
            )}
          </AnimatePresence>
          {summaryError && <p style={{ color: '#ef4444', fontSize: 13, marginTop: 10 }}>{summaryError}</p>}
            </div>{/* inner card */}
          </div>{/* gradient frame */}
        </div>{/* aura wrapper */}


      </div>
    </motion.div>
  );
}
