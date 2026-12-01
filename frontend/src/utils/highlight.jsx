import React from 'react';

/**
 * Highlight salient news keywords inside a plain-text string:
 *   - AI / tech terms, big company names
 *   - startup / funding / market vocabulary, regulators & indices
 *   - money amounts (₹ / $ / Rs) and percentages
 *
 * Usage: <Highlight text={someString} darkMode={darkMode} />
 */

// High-signal terms (case-insensitive, whole-word). Keep curated to avoid noise.
const TERMS = [
  // AI / tech
  'artificial intelligence', 'machine learning', 'generative ai', 'deep learning',
  'neural network', 'large language model', 'llm', 'genai', 'chatgpt', 'openai',
  'gemini', 'copilot', 'nvidia', 'semiconductor', 'cybersecurity', 'quantum',
  'robotics', 'automation', 'data center', 'cloud', '5g', 'chip', 'ai',
  // companies
  'google', 'microsoft', 'apple', 'amazon', 'meta', 'tesla', 'samsung',
  'reliance', 'tata', 'infosys', 'tcs', 'wipro', 'adani', 'paytm',
  // startups / funding
  'startup', 'startups', 'funding', 'seed round', 'series a', 'series b',
  'series c', 'venture capital', 'unicorn', 'ipo', 'valuation', 'acquisition',
  'merger', 'fundraise', 'investment', 'investor',
  // markets / economy
  'rbi', 'sebi', 'sensex', 'nifty', 'inflation', 'gdp', 'fiscal', 'exports', 'imports',
];

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Longer phrases first so they win over their shorter substrings at a position.
const termPattern = TERMS
  .slice()
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|');

const MONEY = '(?:₹|\\$|rs\\.?\\s?)\\s?[0-9][0-9,.]*\\s?(?:trillion|billion|million|crore|lakh|cr|bn|mn)?';
const NUM_UNIT = '[0-9][0-9,.]*\\s?(?:trillion|billion|million|crore|lakh|percent)\\b';
const PERCENT = '[0-9][0-9,.]*\\s?%';

// One outer capturing group; everything inside is non-capturing so String.split
// yields a clean [text, match, text, match, ...] array (matches at odd indices).
const HIGHLIGHT_REGEX = new RegExp(
  `(${MONEY}|${NUM_UNIT}|${PERCENT}|\\b(?:${termPattern})\\b)`,
  'gi'
);

export function Highlight({ text, darkMode = false, style }) {
  if (text == null || text === '') return text ?? null;

  const markStyle = {
    backgroundColor: darkMode ? 'rgba(99,102,241,0.28)' : 'rgba(99,102,241,0.15)',
    color: darkMode ? '#c7d2fe' : '#4338ca',
    padding: '0 3px',
    borderRadius: 4,
    fontWeight: 600,
    ...style,
  };

  const parts = String(text).split(HIGHLIGHT_REGEX);

  return parts.map((part, i) => {
    if (!part) return null;
    return i % 2 === 1
      ? <mark key={i} style={markStyle}>{part}</mark>
      : <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export default Highlight;
