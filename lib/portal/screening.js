import { SignJWT, jwtVerify } from 'jose';
import Paper from '@/models/Paper';

export const AI_MAX_PERCENT = 5;
export const PLAGIARISM_MAX_PERCENT = 7;

function getScreeningSecret() {
  const secretKey = process.env.JWT_SECRET;
  if (!secretKey) {
    throw new Error('JWT_SECRET environment variable is missing.');
  }
  return new TextEncoder().encode(secretKey);
}

export async function signScreeningToken(payload) {
  return new SignJWT({ ...payload, purpose: 'manuscript_screening' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('2h')
    .sign(getScreeningSecret());
}

export async function verifyScreeningToken(token) {
  try {
    const { payload } = await jwtVerify(token, getScreeningSecret(), {
      algorithms: ['HS256'],
    });
    if (payload?.purpose !== 'manuscript_screening') return null;
    return payload;
  } catch {
    return null;
  }
}

function normalizeText(text = '') {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getWordTokens(text = '') {
  return normalizeText(text)
    .split(' ')
    .filter((w) => w.length > 1);
}

function buildNgrams(words, n = 5) {
  const grams = new Set();
  if (words.length < n) return grams;
  for (let i = 0; i <= words.length - n; i++) {
    grams.add(words.slice(i, i + n).join(' '));
  }
  return grams;
}

function splitSentences(text = '') {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 8);
}

function sampleEvenly(items, count) {
  if (items.length <= count) return items;
  const result = [];
  const step = (items.length - 1) / (count - 1);
  for (let i = 0; i < count; i++) {
    result.push(items[Math.round(i * step)]);
  }
  return result;
}

function reconstructOpenAlexAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const words = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      words[pos] = word;
    }
  }
  return words.filter(Boolean).join(' ');
}

async function fetchJsonWithTimeout(url, timeoutMs = 5500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'WISDOM-Journal-Portal/1.0 (mailto:editorial@wisdomj.in)',
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function queryAcademicSources(queryText) {
  const q = encodeURIComponent(queryText.slice(0, 180));
  const [oa, cr, s2] = await Promise.all([
    fetchJsonWithTimeout(
      `https://api.openalex.org/works?search=${q}&per-page=3&select=title,doi,abstract_inverted_index`
    ),
    fetchJsonWithTimeout(
      `https://api.crossref.org/works?query=${q}&rows=3&select=title,DOI,abstract`
    ),
    fetchJsonWithTimeout(
      `https://api.semanticscholar.org/graph/v1/paper/search?query=${q}&limit=3&fields=title,abstract,url`
    ),
  ]);

  const candidates = [];

  if (Array.isArray(oa?.results)) {
    for (const w of oa.results) {
      const abs = reconstructOpenAlexAbstract(w.abstract_inverted_index);
      const combined = `${w.title || ''} ${abs}`.trim();
      if (combined) {
        candidates.push({
          source: 'OpenAlex',
          title: w.title || 'Untitled',
          url: w.doi || '',
          text: combined,
        });
      }
    }
  }

  if (Array.isArray(cr?.message?.items)) {
    for (const item of cr.message.items) {
      const title = Array.isArray(item.title) ? item.title[0] : item.title || '';
      const abs = (item.abstract || '').replace(/<[^>]+>/g, ' ');
      const combined = `${title} ${abs}`.trim();
      if (combined) {
        candidates.push({
          source: 'CrossRef',
          title: title || 'Untitled',
          url: item.DOI ? `https://doi.org/${item.DOI}` : '',
          text: combined,
        });
      }
    }
  }

  if (Array.isArray(s2?.data)) {
    for (const p of s2.data) {
      const combined = `${p.title || ''} ${p.abstract || ''}`.trim();
      if (combined) {
        candidates.push({
          source: 'Semantic Scholar',
          title: p.title || 'Untitled',
          url: p.url || '',
          text: combined,
        });
      }
    }
  }

  return candidates;
}

/**
 * Computes academic & internal plagiarism percentage using 5-gram shingle overlap
 * and token containment against OpenAlex, CrossRef, Semantic Scholar, and MongoDB Papers.
 */
export async function checkPlagiarism(text) {
  const sentences = splitSentences(text);
  const words = getWordTokens(text);

  if (words.length < 25) {
    return {
      plagiarismPercentage: 0,
      matchedSources: [],
      checkedSources: ['OpenAlex', 'CrossRef', 'Semantic Scholar', 'WISDOM Archive'],
    };
  }

  const sampledSentences = sampleEvenly(sentences, 6);
  const candidateMap = new Map();

  // Query academic APIs for sampled key sentences
  const apiBatches = await Promise.all(
    sampledSentences.map((s) => queryAcademicSources(s))
  );
  for (const batch of apiBatches) {
    for (const cand of batch) {
      const key = `${cand.source}:${cand.title.toLowerCase().slice(0, 80)}`;
      if (!candidateMap.has(key)) {
        candidateMap.set(key, cand);
      }
    }
  }

  // Also check against existing WISDOM papers in MongoDB
  try {
    const existingPapers = await Paper.find({})
      .select('paperId title abstract')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    for (const p of existingPapers) {
      const combined = `${p.title || ''} ${p.abstract || ''}`.trim();
      if (combined) {
        candidateMap.set(`DB:${p.paperId}`, {
          source: 'WISDOM Archive',
          title: `${p.paperId}: ${p.title}`,
          url: '',
          text: combined,
        });
      }
    }
  } catch (err) {
    console.warn('Internal DB plagiarism lookup warning:', err.message);
  }

  const candidates = Array.from(candidateMap.values());
  const docNgrams = buildNgrams(words, 5);
  const matchedNgrams = new Set();
  const sourceHits = [];

  for (const cand of candidates) {
    const candWords = getWordTokens(cand.text);
    const candNgrams = buildNgrams(candWords, 5);
    if (candNgrams.size === 0) continue;

    let hitCount = 0;
    for (const gram of candNgrams) {
      if (docNgrams.has(gram)) {
        matchedNgrams.add(gram);
        hitCount++;
      }
    }

    if (hitCount > 0) {
      const overlapPct = Number(
        Math.min(100, (hitCount / Math.max(1, Math.min(docNgrams.size, candNgrams.size))) * 100).toFixed(1)
      );
      if (overlapPct >= 1.5) {
        sourceHits.push({
          source: cand.source,
          title: cand.title,
          url: cand.url,
          similarity: overlapPct,
        });
      }
    }
  }

  // Sentence-level containment boost if exact 6+ word phrases match any candidate
  const doc6Grams = buildNgrams(words, 6);
  let matched6Count = 0;
  for (const cand of candidates) {
    const cand6 = buildNgrams(getWordTokens(cand.text), 6);
    for (const g of cand6) {
      if (doc6Grams.has(g)) matched6Count++;
    }
  }

  const ngramRatio =
    docNgrams.size > 0 ? (matchedNgrams.size / docNgrams.size) * 100 : 0;
  const phraseRatio =
    doc6Grams.size > 0 ? (matched6Count / doc6Grams.size) * 100 : 0;

  const plagiarismPercentage = Number(
    Math.min(100, Math.max(ngramRatio, phraseRatio)).toFixed(1)
  );

  sourceHits.sort((a, b) => b.similarity - a.similarity);

  return {
    plagiarismPercentage,
    matchedSources: sourceHits.slice(0, 5),
    checkedSources: ['OpenAlex', 'CrossRef', 'Semantic Scholar', 'WISDOM Archive'],
  };
}

function splitIntoWordChunks(text, chunkWords = 240, maxChunks = 6) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const allChunks = [];
  for (let i = 0; i < words.length; i += chunkWords) {
    const slice = words.slice(i, i + chunkWords).join(' ');
    if (slice.split(/\s+/).length >= 30) {
      allChunks.push(slice);
    }
  }
  if (allChunks.length === 0) {
    return [words.join(' ')];
  }
  return sampleEvenly(allChunks, maxChunks);
}

function computeMattr(words, windowSize = 50) {
  if (words.length === 0) return 1;
  if (words.length <= windowSize) {
    return new Set(words).size / words.length;
  }
  let sum = 0;
  const steps = words.length - windowSize + 1;
  for (let i = 0; i < steps; i++) {
    const win = new Set(words.slice(i, i + windowSize));
    sum += win.size / windowSize;
  }
  return sum / steps;
}

const HIGH_SIGNAL_AI_COMBINATIONS = [
  'it is worth noting',
  'it is important to note',
  'delve into',
  'tapestry of',
  'plays a pivotal role',
  'plays a crucial role',
  'pivotal role in',
  'crucial role in',
  'in the realm of',
  'underscores the importance',
  'underscore the importance',
  'cannot be overstated',
  'paves the way for',
  'a comprehensive framework',
  'comprehensive regulatory framework',
  'nuanced understanding',
  'unprecedented precision',
  'raise critical ethical concerns',
  'raises critical ethical concerns',
  'double-edged sword',
  'shed light on',
  'foster innovation',
  'rapidly evolving',
  'ever-evolving landscape',
  'a testament to',
  'stands as a testament',
  'navigating the complexities',
  'at the forefront of',
  'holistic approach',
  'myriad of',
  'beacon of hope',
  'serves as a reminder',
  'unlocking the potential',
  'bridging the gap between',
  'in today s',
  'landscape of',
  'multifaceted',
];

const MEDIUM_SIGNAL_AI_COMBINATIONS = [
  'it is imperative',
  'it is crucial to',
  'it is essential to',
  'furthermore',
  'moreover',
  'consequently',
  'nevertheless',
  'additionally',
  'in conclusion',
  'in summary',
  'on the other hand',
  'as a result',
  'not only',
  'but also',
  'while it is true',
  'by contrast',
];

const AI_STARTER_REGEX =
  /^(furthermore|moreover|additionally|consequently|nevertheless|in conclusion|in summary|overall|thus|therefore|while|although|not only)\b/i;

const SCHOLARLY_ANCHOR_REGEX =
  /\b(19|20)\d{2}\b|\d+%|\bet al\.|\bvs\.|\bv\.|§|\bair\b|\bscc\b|\bsec\.\s*\d+/i;

function scoreWindowForAi(windowSentences) {
  const windowText = windowSentences.join('. ');
  const lower = windowText.toLowerCase();
  const tokens = getWordTokens(windowText);
  if (tokens.length < 15) return { flagged: false, score: 0 };

  let signalCount = 0;

  // Signal 1: AI word-combination n-grams
  let comboScore = 0;
  let comboHits = 0;
  for (const phrase of HIGH_SIGNAL_AI_COMBINATIONS) {
    if (lower.includes(phrase)) {
      comboScore += 18;
      comboHits++;
    }
  }
  for (const phrase of MEDIUM_SIGNAL_AI_COMBINATIONS) {
    const re = new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
    const matches = lower.match(re);
    if (matches) {
      comboScore += matches.length * 9;
      comboHits += matches.length;
    }
  }
  comboScore = Math.min(55, comboScore);
  if (comboHits > 0) signalCount++;

  // Signal 2: Formulaic sentence-starter patterning
  const starterHits = windowSentences.filter((s) => AI_STARTER_REGEX.test(s.trim())).length;
  const starterScore = starterHits >= 2 ? 18 : starterHits === 1 ? 6 : 0;
  if (starterHits >= 2) signalCount++;

  // Signal 3: Local sentence-length burstiness (CV = stdDev / mean)
  const sentLengths = windowSentences.map((s) => s.split(/\s+/).length);
  const sentMean = sentLengths.reduce((a, b) => a + b, 0) / sentLengths.length;
  const sentVar =
    sentLengths.reduce((acc, l) => acc + Math.pow(l - sentMean, 2), 0) /
    sentLengths.length;
  const sentCv = sentMean > 0 ? Math.sqrt(sentVar) / sentMean : 0;
  const burstinessScore =
    sentCv < 0.34 ? Math.min(25, ((0.34 - sentCv) / 0.22) * 25) : 0;
  if (sentCv < 0.28) signalCount++;

  // Signal 4: Local lexical diversity via MATTR-30
  const mattr = computeMattr(tokens, 30);
  const lexicalScore = mattr < 0.74 ? Math.min(15, ((0.74 - mattr) / 0.16) * 15) : 0;
  if (mattr < 0.7) signalCount++;

  // Signal 5: Scholarly specificity relief (empirical/legal citations protect human text)
  const anchorRelief = SCHOLARLY_ANCHOR_REGEX.test(windowText) ? 10 : 0;

  const totalWindowScore = Math.max(
    0,
    comboScore + starterScore + burstinessScore + lexicalScore - anchorRelief
  );
  const flagged = totalWindowScore >= 32 && signalCount >= 2;
  return { flagged, score: totalWindowScore };
}

/**
 * 100% deterministic, zero-API sliding-window NLP AI detector.
 * Breaks the text into overlapping 3-sentence bits and checks each bit
 * for AI-made word combinations, starter templates, burstiness, and lexical diversity.
 */
function computeNlpAiScore(text) {
  const sentences = text
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 4);

  if (sentences.length < 3) {
    if (sentences.length === 0) return { aiPercentage: 0, flaggedWindows: 0, totalWindows: 0 };
    const single = scoreWindowForAi(sentences);
    return {
      aiPercentage: single.flagged ? 100 : 0,
      flaggedWindows: single.flagged ? 1 : 0,
      totalWindows: 1,
    };
  }

  const windows = [];
  for (let i = 0; i <= sentences.length - 3; i++) {
    windows.push(sentences.slice(i, i + 3));
  }

  let flaggedWindows = 0;
  for (const win of windows) {
    if (scoreWindowForAi(win).flagged) {
      flaggedWindows++;
    }
  }

  const aiPercentage = Number(((flaggedWindows / windows.length) * 100).toFixed(1));
  return {
    aiPercentage,
    flaggedWindows,
    totalWindows: windows.length,
  };
}

export async function checkAiContent(text) {
  const nlp = computeNlpAiScore(text);

  return {
    aiPercentage: nlp.aiPercentage,
    aiProvider: 'WISDOM NLP Combination Detector',
    aiReasoning: `Flagged ${nlp.flaggedWindows} of ${nlp.totalWindows} sliding text windows via deterministic n-gram & stylometric analysis.`,
    nlpScore: nlp.aiPercentage,
  };
}

export async function screenManuscriptText(text) {
  const [aiResult, plagResult] = await Promise.all([
    checkAiContent(text),
    checkPlagiarism(text),
  ]);

  const aiPercentage = aiResult.aiPercentage;
  const plagiarismPercentage = plagResult.plagiarismPercentage;
  const passed =
    aiPercentage <= AI_MAX_PERCENT &&
    plagiarismPercentage <= PLAGIARISM_MAX_PERCENT;

  return {
    aiPercentage,
    plagiarismPercentage,
    aiCap: AI_MAX_PERCENT,
    plagiarismCap: PLAGIARISM_MAX_PERCENT,
    passed,
    aiProvider: aiResult.aiProvider,
    aiReasoning: aiResult.aiReasoning || '',
    matchedSources: plagResult.matchedSources,
    checkedSources: plagResult.checkedSources,
  };
}
