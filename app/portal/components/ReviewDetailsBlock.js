'use client';

import {
  REVIEW_CRITERIA,
  LEGACY_CRITERIA,
  computeTotalScore,
  getRecommendationMeta,
  hasNewRubricScores,
} from '@/lib/portal/reviewRubric';

export default function ReviewDetailsBlock({ review, showConfidential = false }) {
  const useNew = hasNewRubricScores(review?.scores);
  const criteria = useNew ? REVIEW_CRITERIA : LEGACY_CRITERIA;
  const totalScore =
    typeof review?.totalScore === 'number'
      ? review.totalScore
      : computeTotalScore(review?.scores);
  const recMeta = getRecommendationMeta(
    review?.suggestedRecommendation || review?.recommendation
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
        {useNew && (
          <span
            className="portal-tag"
            style={{
              background: '#eef2ff',
              color: '#3730a3',
              fontWeight: 800,
              border: '1px solid #c7d2fe',
            }}
          >
            Total Score: {totalScore} / 100
          </span>
        )}
        {review?.recommendation && (
          <span
            className="portal-tag"
            style={{
              background: recMeta.bg,
              color: recMeta.color,
              fontWeight: 700,
              border: `1px solid ${recMeta.color}40`,
            }}
          >
            Recommendation: {recMeta.label}
          </span>
        )}
        {review?.overallRecommendation && (
          <span
            className="portal-tag"
            style={{
              background: '#f8fafc',
              color: '#475569',
              border: '1px solid #e2e8f0',
            }}
          >
            Optional Overall: {getRecommendationMeta(review.overallRecommendation).label}
          </span>
        )}
      </div>

      {review?.scores && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
            gap: '0.45rem',
          }}
        >
          {criteria.map((c) => (
            <div
              key={c.key}
              style={{
                padding: '0.45rem 0.65rem',
                borderRadius: '8px',
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.5rem',
                fontSize: '0.8rem',
              }}
            >
              <span style={{ color: '#475569', fontWeight: 600 }}>
                {c.number ? `${c.number}. ` : ''}
                {c.title}
              </span>
              <strong style={{ color: '#4f46e5', whiteSpace: 'nowrap' }}>
                {review.scores[c.key] ?? '—'}/10
              </strong>
            </div>
          ))}
        </div>
      )}

      {review?.strengths && (
        <div style={{ fontSize: '0.88rem', color: '#1e293b', whiteSpace: 'pre-wrap' }}>
          <strong>Strengths:</strong> {review.strengths}
        </div>
      )}

      {review?.weaknesses && (
        <div style={{ fontSize: '0.88rem', color: '#1e293b', whiteSpace: 'pre-wrap' }}>
          <strong>Weaknesses:</strong> {review.weaknesses}
        </div>
      )}

      {review?.suggestions && (
        <div style={{ fontSize: '0.88rem', color: '#1e293b', whiteSpace: 'pre-wrap' }}>
          <strong>Suggestions for Improvement:</strong> {review.suggestions}
        </div>
      )}

      {review?.commentsToAuthor && (
        <div style={{ fontSize: '0.88rem', color: '#1e293b', whiteSpace: 'pre-wrap' }}>
          <strong>Comments to Author:</strong> {review.commentsToAuthor}
        </div>
      )}

      {showConfidential && review?.confidentialComments && (
        <div
          style={{
            fontSize: '0.86rem',
            color: '#92400e',
            background: '#fffbeb',
            padding: '0.65rem 0.85rem',
            borderRadius: '8px',
            border: '1px solid #fde68a',
            whiteSpace: 'pre-wrap',
          }}
        >
          <strong>Confidential to Editor:</strong> {review.confidentialComments}
        </div>
      )}
    </div>
  );
}
