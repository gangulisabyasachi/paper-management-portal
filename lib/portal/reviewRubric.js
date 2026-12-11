export const MAX_REVIEW_WORDS = 120;

export const REVIEW_CRITERIA = [
  {
    key: 'originalityNovelty',
    number: 1,
    title: 'Originality and Novelty',
    question:
      'Does the research present original ideas, new findings, or a meaningful contribution to existing academic knowledge?',
  },
  {
    key: 'relevanceOfResearch',
    number: 2,
    title: 'Relevance of Research',
    question:
      'Is the research topic relevant, significant and appropriate to the scope of the journal?',
  },
  {
    key: 'clarityOfObjectives',
    number: 3,
    title: 'Clarity of Research Objectives',
    question:
      'Are the research problem, objectives and research questions clearly defined?',
  },
  {
    key: 'literatureReview',
    number: 4,
    title: 'Literature Review',
    question:
      'Does the paper demonstrate an adequate understanding of existing literature and relevant scholarly research?',
  },
  {
    key: 'researchMethodology',
    number: 5,
    title: 'Research Methodology',
    question:
      'Is the research design, methodology, sampling and data collection process appropriate and scientifically sound?',
  },
  {
    key: 'dataAnalysis',
    number: 6,
    title: 'Data Analysis and Interpretation',
    question:
      'Are the data analysis techniques appropriate, and are the findings interpreted accurately and logically?',
  },
  {
    key: 'resultsAndFindings',
    number: 7,
    title: 'Results and Findings',
    question:
      'Are the research findings clearly presented and adequately supported by evidence?',
  },
  {
    key: 'discussionAndConclusion',
    number: 8,
    title: 'Discussion and Conclusion',
    question:
      'Do the discussion and conclusions logically follow from the research findings and address the stated objectives?',
  },
  {
    key: 'referencesAndIntegrity',
    number: 9,
    title: 'References and Academic Integrity',
    question:
      'Are the references relevant and properly cited? Does the manuscript demonstrate originality and comply with ethical research standards?',
  },
  {
    key: 'writingQuality',
    number: 10,
    title: 'Writing Quality and Presentation',
    question:
      'Is the manuscript well-organised, clearly written, academically presented and formatted according to journal standards?',
  },
];

export const LEGACY_CRITERIA = [
  { key: 'originality', title: 'Originality & Novelty' },
  { key: 'methodology', title: 'Methodology & Rigor' },
  { key: 'clarity', title: 'Clarity & Presentation' },
  { key: 'significance', title: 'Scholarly Significance' },
  { key: 'overall', title: 'Overall Assessment' },
];

export const RECOMMENDATION_OPTIONS = [
  { value: 'accept', label: 'Accept', range: '85–100', color: '#059669', bg: '#ecfdf5' },
  { value: 'minor_revisions', label: 'Minor Revision', range: '70–84', color: '#0284c7', bg: '#f0f9ff' },
  { value: 'major_revisions', label: 'Major Revision', range: '50–69', color: '#d97706', bg: '#fffbeb' },
  { value: 'reject', label: 'Reject', range: '0–49', color: '#dc2626', bg: '#fef2f2' },
];

export function getSuggestedRecommendation(totalScore) {
  const n = Number(totalScore) || 0;
  if (n >= 85) return 'accept';
  if (n >= 70) return 'minor_revisions';
  if (n >= 50) return 'major_revisions';
  return 'reject';
}

export function getRecommendationMeta(value) {
  return (
    RECOMMENDATION_OPTIONS.find((opt) => opt.value === value) || {
      value: value || 'reject',
      label: value ? value.replace(/_/g, ' ') : 'Pending',
      range: '',
      color: '#475569',
      bg: '#f8fafc',
    }
  );
}

export function countWords(text = '') {
  const trimmed = String(text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function computeTotalScore(scores = {}) {
  return REVIEW_CRITERIA.reduce((sum, item) => {
    const val = Number(scores?.[item.key]);
    if (!Number.isFinite(val)) return sum;
    return sum + Math.max(0, Math.min(10, Math.round(val)));
  }, 0);
}

export function hasNewRubricScores(scores = {}) {
  return REVIEW_CRITERIA.some((c) => typeof scores?.[c.key] === 'number');
}
