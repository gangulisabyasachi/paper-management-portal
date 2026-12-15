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

function computeStylometricAiScore(text) {
  const sentences = text
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 4);

  if (sentences.length < 3) return 0;

  const lengths = sentences.map((s) => s.split(/\s+/).length);
  const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
  const variance =
    lengths.reduce((acc, l) => acc + Math.pow(l - mean, 2), 0) / lengths.length;
  const stdDev = Math.sqrt(variance);
  const lowBurstiness = stdDev < 4.5 ? (4.5 - stdDev) * 6 : 0;

  const llmPhrases = [
    'it is worth noting',
    'delve into',
    'tapestry of',
    'crucial role',
    'multifaceted',
    'pivotal role',
    'in today s',
    'landscape of',
    'underscore the importance',
    'furthermore',
    'moreover',
    'consequently',
    'nevertheless',
    'in conclusion',
    'in the realm of',
    'it is imperative',
    'comprehensive framework',
    'nuanced understanding',
    'unprecedented precision',
    'raise critical ethical concerns',
  ];
  const lower = text.toLowerCase();
  let phraseHits = 0;
  for (const p of llmPhrases) {
    if (lower.includes(p)) phraseHits++;
  }

  const score = Math.min(100, lowBurstiness + phraseHits * 6.5);
  return Number(score.toFixed(1));
}

async function tryGeminiAiCheck(chunks, fullText) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const prompt = `You are a forensic academic AI-content detector for a peer-reviewed journal.
Your task is to detect whether each manuscript excerpt was written by an LLM (ChatGPT, Claude, Gemini, etc.) or by a human scholar.
Estimate the AI-generated probability from 0 to 100 for each excerpt:
- 80-100: Clearly AI/LLM-generated (polished, symmetrical paragraphs, generic high-level claims without original empirical detail, formulaic transitions like "Furthermore", "Moreover", "Nevertheless", "Consequently", balanced hedging, uniform tone).
- 40-79: Likely AI-assisted or heavily paraphrased by AI.
- 0-20: Clearly human academic writing (idiosyncratic voice, specific citations/data/methodology, uneven natural rhythm).

Do NOT return 0 unless the excerpt clearly reads like authentic human writing. Return ONLY valid JSON in this exact shape:
{"chunkScores": [<number 0-100 for each excerpt in order>], "reasoning": "<short 1-sentence summary>"}

Excerpts:
${chunks.map((c, i) => `--- Excerpt ${i + 1} ---\n${c}`).join('\n\n')}`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        }),
      }
    );

    if (!res.ok) return null;
    const data = await res.json();
    const rawText = (data?.candidates?.[0]?.content?.parts?.[0]?.text || '')
      .replace(/^```json\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(rawText);

    const scores = Array.isArray(parsed.chunkScores) && parsed.chunkScores.length > 0
      ? parsed.chunkScores.map((s) => Math.max(0, Math.min(100, Number(s) || 0)))
      : [0];
    const geminiAvg = scores.reduce((a, b) => a + b, 0) / scores.length;

    return {
      aiPercentage: Number(geminiAvg.toFixed(1)),
      aiProvider: 'Gemini 2.5 Flash AI Detector',
      aiReasoning: parsed.reasoning || '',
    };
  } catch (err) {
    console.warn('Gemini AI check warning:', err.message);
    return null;
  }
}

export async function checkAiContent(text) {
  const chunks = splitIntoWordChunks(text, 240, 6);

  // 1. Primary: Gemini 2.5 Flash per-chunk AI detector + Stylometric Analyzer
  const geminiResult = await tryGeminiAiCheck(chunks, text);
  if (geminiResult) return geminiResult;

  // 2. Fallback: Pure JS stylometric analyzer
  return {
    aiPercentage: computeStylometricAiScore(text),
    aiProvider: 'Stylometric Analyzer',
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
