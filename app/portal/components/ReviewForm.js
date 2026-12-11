'use client';

import { useState } from 'react';
import {
  REVIEW_CRITERIA,
  LEGACY_CRITERIA,
  RECOMMENDATION_OPTIONS,
  MAX_REVIEW_WORDS,
  countWords,
  computeTotalScore,
  getSuggestedRecommendation,
  getRecommendationMeta,
  hasNewRubricScores,
} from '@/lib/portal/reviewRubric';

function buildInitialScores(existingScores) {
  const init = {};
  for (const c of REVIEW_CRITERIA) {
    init[c.key] =
      typeof existingScores?.[c.key] === 'number' ? existingScores[c.key] : 0;
  }
  return init;
}

export default function ReviewForm({ reviewId, existingReview, onSubmitted }) {
  const isCompleted = existingReview?.status === 'completed';

  const [scores, setScores] = useState(() =>
    buildInitialScores(existingReview?.scores)
  );
  const [overallRecommendation, setOverallRecommendation] = useState(
    existingReview?.overallRecommendation || ''
  );
  const [strengths, setStrengths] = useState(existingReview?.strengths || '');
  const [weaknesses, setWeaknesses] = useState(existingReview?.weaknesses || '');
  const [suggestions, setSuggestions] = useState(
    existingReview?.suggestions || ''
  );
  const [confidentialComments, setConfidentialComments] = useState(
    existingReview?.confidentialComments || ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const totalScore = computeTotalScore(scores);
  const suggestedRec = getSuggestedRecommendation(totalScore);
  const suggestedMeta = getRecommendationMeta(suggestedRec);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const wordChecks = [
      { label: 'Strengths of the Manuscript', value: strengths },
      { label: 'Weaknesses of the Manuscript', value: weaknesses },
      { label: 'Suggestions for Improvement', value: suggestions },
      { label: 'Confidential Comments to the Editor', value: confidentialComments },
    ];
    for (const check of wordChecks) {
      if (countWords(check.value) > MAX_REVIEW_WORDS) {
        setError(
          `${check.label} exceeds the ${MAX_REVIEW_WORDS}-word limit.`
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/portal/reviews/${reviewId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scores,
          overallRecommendation: overallRecommendation || undefined,
          strengths: strengths.trim(),
          weaknesses: weaknesses.trim(),
          suggestions: suggestions.trim(),
          confidentialComments: confidentialComments.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to submit review.');
      } else {
        setSuccess(
          'Review submitted successfully! Thank you for your contribution.'
        );
        onSubmitted?.(data.review);
      }
    } catch {
      setError('Network error while submitting review.');
    } finally {
      setSubmitting(false);
    }
  };

  if (isCompleted) {
    const useNew = hasNewRubricScores(existingReview.scores);
    const displayCriteria = useNew ? REVIEW_CRITERIA : LEGACY_CRITERIA;
    const savedTotal =
      typeof existingReview.totalScore === 'number'
        ? existingReview.totalScore
        : computeTotalScore(existingReview.scores);
    const savedSuggested =
      existingReview.suggestedRecommendation ||
      existingReview.recommendation ||
      getSuggestedRecommendation(savedTotal);
    const savedMeta = getRecommendationMeta(savedSuggested);

    return (
      <div className="portal-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '1.25rem',
            flexWrap: 'wrap',
            gap: '0.5rem',
          }}
        >
          <h3 style={{ fontSize: '1.15rem', fontWeight: 700 }}>
            Submitted Peer Review
          </h3>
          <span className="portal-badge completed">
            Completed{' '}
            {existingReview.completedAt
              ? new Date(existingReview.completedAt).toLocaleDateString()
              : ''}
          </span>
        </div>

        {useNew && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.75rem',
              padding: '1rem 1.25rem',
              borderRadius: '12px',
              background: savedMeta.bg,
              border: `1px solid ${savedMeta.color}40`,
              marginBottom: '1.25rem',
            }}
          >
            <div>
              <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 700 }}>
                TOTAL SCORE
              </div>
              <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#0f172a' }}>
                {savedTotal} <span style={{ fontSize: '0.95rem', color: '#64748b' }}>/ 100</span>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 700 }}>
                RULE-BASED RECOMMENDATION
              </div>
              <div style={{ fontSize: '1.1rem', fontWeight: 800, color: savedMeta.color }}>
                {savedMeta.label}
              </div>
              {existingReview.overallRecommendation && (
                <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: '0.15rem' }}>
                  Optional Overall Recommendation:{' '}
                  <strong>
                    {getRecommendationMeta(existingReview.overallRecommendation).label}
                  </strong>
                </div>
              )}
            </div>
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '0.75rem',
            marginBottom: '1.25rem',
          }}
        >
          {displayCriteria.map((c) => (
            <div
              key={c.key}
              style={{
                padding: '0.8rem 0.95rem',
                borderRadius: '10px',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
              }}
            >
              <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>
                {c.number ? `${c.number}. ` : ''}
                {c.title}
              </div>
              <div
                style={{
                  fontSize: '1.25rem',
                  fontWeight: 800,
                  color: '#4f46e5',
                  marginTop: '0.2rem',
                }}
              >
                {existingReview.scores?.[c.key] ?? '—'}{' '}
                <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>/ 10</span>
              </div>
            </div>
          ))}
        </div>

        {existingReview.strengths && (
          <div style={{ marginBottom: '0.9rem' }}>
            <div className="portal-label">Strengths of the Manuscript</div>
            <div style={{ padding: '0.85rem 1rem', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', whiteSpace: 'pre-wrap', fontSize: '0.9rem' }}>
              {existingReview.strengths}
            </div>
          </div>
        )}

        {existingReview.weaknesses && (
          <div style={{ marginBottom: '0.9rem' }}>
            <div className="portal-label">Weaknesses of the Manuscript</div>
            <div style={{ padding: '0.85rem 1rem', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', whiteSpace: 'pre-wrap', fontSize: '0.9rem' }}>
              {existingReview.weaknesses}
            </div>
          </div>
        )}

        {existingReview.suggestions && (
          <div style={{ marginBottom: '0.9rem' }}>
            <div className="portal-label">Suggestions for Improvement</div>
            <div style={{ padding: '0.85rem 1rem', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', whiteSpace: 'pre-wrap', fontSize: '0.9rem' }}>
              {existingReview.suggestions}
            </div>
          </div>
        )}

        {existingReview.commentsToAuthor && (
          <div style={{ marginBottom: '0.9rem' }}>
            <div className="portal-label">Comments to Author</div>
            <div style={{ padding: '0.85rem 1rem', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', whiteSpace: 'pre-wrap', fontSize: '0.9rem' }}>
              {existingReview.commentsToAuthor}
            </div>
          </div>
        )}

        {existingReview.confidentialComments && (
          <div>
            <div className="portal-label">Confidential Comments to Editor</div>
            <div
              style={{
                padding: '0.85rem 1rem',
                borderRadius: '10px',
                background: '#fffbeb',
                border: '1px solid #fde68a',
                whiteSpace: 'pre-wrap',
                fontSize: '0.9rem',
              }}
            >
              {existingReview.confidentialComments}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="portal-card"
      style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}
    >
      <div>
        <h3 style={{ fontSize: '1.15rem', fontWeight: 700 }}>
          Peer Review Evaluation Form
        </h3>
        <p style={{ fontSize: '0.84rem', color: '#64748b', marginTop: '0.2rem' }}>
          Score each of the 10 criteria from <strong>0</strong> to <strong>10</strong> (100 points total). The recommendation is calculated automatically from your total score.
        </p>
      </div>

      {error && (
        <div className="portal-alert error">
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="portal-alert success">
          <span>{success}</span>
        </div>
      )}

      {/* 10 Evaluation Questions */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        {REVIEW_CRITERIA.map((c) => (
          <div
            key={c.key}
            style={{
              padding: '0.95rem 1.1rem',
              borderRadius: '12px',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '1rem',
                marginBottom: '0.45rem',
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.93rem', color: '#0f172a' }}>
                  {c.number}. {c.title}
                </div>
                <div style={{ fontSize: '0.82rem', color: '#475569', marginTop: '0.15rem' }}>
                  {c.question}
                </div>
              </div>
              <span
                style={{
                  fontWeight: 800,
                  color: '#4f46e5',
                  fontSize: '1rem',
                  whiteSpace: 'nowrap',
                  background: '#eef2ff',
                  padding: '0.2rem 0.6rem',
                  borderRadius: '8px',
                }}
              >
                {scores[c.key]} / 10
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="10"
              step="1"
              value={scores[c.key]}
              onChange={(e) =>
                setScores((prev) => ({ ...prev, [c.key]: Number(e.target.value) }))
              }
              style={{ width: '100%', accentColor: '#4f46e5', cursor: 'pointer' }}
            />
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '0.72rem',
                color: '#94a3b8',
              }}
            >
              <span>0</span>
              <span>5</span>
              <span>10</span>
            </div>
          </div>
        ))}
      </div>

      {/* Live Total Score & Rule-Based Suggested Recommendation */}
      <div
        style={{
          padding: '1.1rem 1.25rem',
          borderRadius: '12px',
          background: suggestedMeta.bg,
          border: `1px solid ${suggestedMeta.color}45`,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              Total Score
            </div>
            <div style={{ fontSize: '1.7rem', fontWeight: 800, color: '#0f172a' }}>
              {totalScore} <span style={{ fontSize: '0.95rem', color: '#64748b' }}>/ 100</span>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              Suggested Recommendation (Rule-Based)
            </div>
            <div style={{ fontSize: '1.2rem', fontWeight: 800, color: suggestedMeta.color }}>
              {suggestedMeta.label}
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0.5rem',
            fontSize: '0.76rem',
            color: '#475569',
          }}
        >
          {RECOMMENDATION_OPTIONS.slice()
            .reverse()
            .map((band) => (
              <span
                key={band.value}
                style={{
                  padding: '0.2rem 0.55rem',
                  borderRadius: '6px',
                  background: '#ffffff',
                  border:
                    suggestedRec === band.value
                      ? `1.5px solid ${band.color}`
                      : '1px solid #e2e8f0',
                  fontWeight: suggestedRec === band.value ? 700 : 500,
                  color: suggestedRec === band.value ? band.color : '#64748b',
                }}
              >
                {band.range}: {band.label}
              </span>
            ))}
        </div>
      </div>

      {/* Optional Section */}
      <div
        style={{
          borderTop: '1px solid #e2e8f0',
          paddingTop: '1.15rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
        }}
      >
        <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
          Optional Feedback &amp; Remarks
        </div>

        <div>
          <label className="portal-label">
            Overall Recommendation (Optional — primary recommendation remains rule-based)
          </label>
          <select
            className="portal-select"
            value={overallRecommendation}
            onChange={(e) => setOverallRecommendation(e.target.value)}
          >
            <option value="">— Optional (Use rule-based score band) —</option>
            {RECOMMENDATION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {[
          {
            label: 'Strengths of the Manuscript (Optional)',
            value: strengths,
            setter: setStrengths,
            placeholder: 'Key strengths and contributions of the manuscript...',
          },
          {
            label: 'Weaknesses of the Manuscript (Optional)',
            value: weaknesses,
            setter: setWeaknesses,
            placeholder: 'Methodological, structural, or analytical weaknesses...',
          },
          {
            label: 'Suggestions for Improvement (Optional)',
            value: suggestions,
            setter: setSuggestions,
            placeholder: 'Actionable suggestions for the author(s)...',
          },
          {
            label: 'Confidential Comments to the Editor (Optional — not visible to author)',
            value: confidentialComments,
            setter: setConfidentialComments,
            placeholder: 'Private remarks for the Editor / Admin only...',
          },
        ].map((field) => {
          const words = countWords(field.value);
          const overLimit = words > MAX_REVIEW_WORDS;
          return (
            <div key={field.label}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '0.35rem',
                }}
              >
                <label className="portal-label" style={{ margin: 0 }}>
                  {field.label}
                </label>
                <span
                  style={{
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    color: overLimit ? '#dc2626' : '#64748b',
                  }}
                >
                  {words} / {MAX_REVIEW_WORDS} words
                </span>
              </div>
              <textarea
                className="portal-textarea"
                rows={3}
                placeholder={field.placeholder}
                value={field.value}
                onChange={(e) => field.setter(e.target.value)}
                style={{
                  borderColor: overLimit ? '#dc2626' : undefined,
                }}
              />
            </div>
          );
        })}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="submit"
          className="portal-btn portal-btn-primary"
          disabled={submitting}
        >
          {submitting ? 'Submitting Review...' : 'Submit Final Review'}
        </button>
      </div>
    </form>
  );
}
