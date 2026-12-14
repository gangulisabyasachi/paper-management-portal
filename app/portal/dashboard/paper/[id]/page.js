'use client';

import { useEffect, useState, use } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import StatusBadge from '../../../components/StatusBadge';
import StatusTracker from '../../../components/StatusTracker';
import FileUpload from '../../../components/FileUpload';
import PayJournalModal from '../../../components/PayJournalModal';
import ScreeningScanner from '../../../components/ScreeningScanner';
import ReviewDetailsBlock from '../../../components/ReviewDetailsBlock';
import {
  uploadManuscriptFile,
  computeFileHash,
  extractManuscriptText,
} from '@/lib/portal/clientUpload';

export default function SubmitterPaperDetailPage({ params }) {
  const { id } = use(params);
  const searchParams = useSearchParams();
  const justSubmitted = searchParams.get('submitted') === '1';

  const [paper, setPaper] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [paymentOrders, setPaymentOrders] = useState([]);
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revisionFile, setRevisionFile] = useState(null);
  const [uploadingRevision, setUploadingRevision] = useState(false);
  const [revisionMsg, setRevisionMsg] = useState('');
  const [revScreening, setRevScreening] = useState(false);
  const [revScreeningStatus, setRevScreeningStatus] = useState('');
  const [revScreeningResult, setRevScreeningResult] = useState(null);
  const [revScreeningToken, setRevScreeningToken] = useState('');

  const loadPaper = async () => {
    try {
      const res = await fetch(`/api/portal/papers/${id}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Unable to load paper.');
      } else {
        setPaper(data.paper);
        setReviews(data.reviews || []);
        setPaymentOrders(data.paymentOrders || []);
      }
    } catch {
      setError('Network error loading manuscript.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPaper();
  }, [id]);

  const handleRevisionFileSelect = (file) => {
    setRevisionFile(file);
    setRevScreeningResult(null);
    setRevScreeningToken('');
    setRevScreeningStatus('');
    setError('');
  };

  const handleRevisionScreen = async () => {
    if (!revisionFile) return;
    setError('');
    setRevScreening(true);
    setRevScreeningResult(null);
    setRevScreeningToken('');

    try {
      setRevScreeningStatus('Reading revised manuscript in-memory...');
      const [text, fileHash] = await Promise.all([
        extractManuscriptText(revisionFile),
        computeFileHash(revisionFile),
      ]);

      setRevScreeningStatus('Checking AI (≤ 5%) & Plagiarism (≤ 7%)...');
      const minScanDelay = new Promise((resolve) => setTimeout(resolve, 25000));
      const [res] = await Promise.all([
        fetch('/api/portal/screen-manuscript', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            fileHash,
            fileName: revisionFile.name,
          }),
        }),
        minScanDelay,
      ]);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to screen revised manuscript.');
        return;
      }
      setRevScreeningResult(data);
      if (data.passed && data.screeningToken) {
        setRevScreeningToken(data.screeningToken);
      }
    } catch (err) {
      setError(err?.message || 'Error while screening revised manuscript.');
    } finally {
      setRevScreening(false);
      setRevScreeningStatus('');
    }
  };

  const handleRevisionUpload = async (e) => {
    e.preventDefault();
    if (!revisionFile || !revScreeningToken) return;
    setUploadingRevision(true);
    setRevisionMsg('');
    setError('');
    try {
      const uploadedFile = await uploadManuscriptFile(revisionFile, setRevisionMsg);
      const res = await fetch(`/api/portal/papers/${id}/revisions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uploadedFile,
          screeningToken: revScreeningToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to upload revision.');
        setRevisionMsg('');
      } else {
        setRevisionFile(null);
        setRevScreeningResult(null);
        setRevScreeningToken('');
        setRevisionMsg(`Revision v${data.paper.currentVersion} uploaded and replaced previous file!`);
        await loadPaper();
      }
    } catch (err) {
      setError(err?.message || 'Network error while uploading revision.');
      setRevisionMsg('');
    } finally {
      setUploadingRevision(false);
    }
  };

  if (loading) {
    return <div className="portal-skeleton" style={{ height: '260px' }} />;
  }

  if (error || !paper) {
    return (
      <div className="portal-alert error">
        <span>{error || 'Paper not found.'}</span>
      </div>
    );
  }

  const issueLabel = paper.targetIssue
    ? paper.targetIssue.title ||
      `WISDOM Journal Vol ${paper.targetIssue.volume} Issue ${paper.targetIssue.issue}`
    : '—';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
        <Link href="/portal/dashboard" className="portal-btn portal-btn-outline portal-btn-sm">
          ← Back to My Submissions
        </Link>
        {paper.files?.length > 0 && !paper.filesDeleted ? (
          <a
            href={`/api/portal/papers/${paper._id}/download`}
            target="_blank"
            rel="noopener noreferrer"
            className="portal-btn portal-btn-primary portal-btn-sm"
          >
            Download Manuscript (v{paper.currentVersion})
          </a>
        ) : (
          <span className="portal-badge withdrawn">Files Deleted / Unavailable</span>
        )}
      </div>

      {paper.status === 'apc_expired' && (
        <div
          className="portal-alert error"
          style={{ fontWeight: 700, borderLeft: '4px solid #dc2626' }}
        >
          <span>
            REJECTED DUE TO NON-PAYMENT OF APC. CONTACT EDITOR FOR FURTHER DETAILS.
          </span>
        </div>
      )}

      {justSubmitted && (
        <div className="portal-alert success">
          <span>
            Manuscript submitted successfully! Your unique Paper ID is{' '}
            <strong>{paper.paperId}</strong>.
          </span>
        </div>
      )}

      {revisionMsg && (
        <div className="portal-alert success">
          <span>{revisionMsg}</span>
        </div>
      )}

      {paymentNotice && (
        <div className="portal-alert success">
          <span>{paymentNotice}</span>
        </div>
      )}

      <div className="portal-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <span style={{ fontFamily: 'monospace', fontWeight: 800, color: '#4f46e5', background: '#eef2ff', padding: '0.28rem 0.7rem', borderRadius: '8px', fontSize: '0.88rem' }}>
              {paper.paperId}
            </span>
            <span className="portal-tag">{issueLabel}</span>
          </div>
          <StatusBadge status={paper.status} />
        </div>

        <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.75rem' }}>
          {paper.title}
        </h1>
        <p style={{ fontSize: '0.92rem', color: '#334155', whiteSpace: 'pre-wrap', lineHeight: 1.65 }}>
          {paper.abstract}
        </p>

        {paper.keywords?.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '1rem' }}>
            {paper.keywords.map((kw, i) => (
              <span key={i} className="portal-tag">#{kw}</span>
            ))}
          </div>
        )}
      </div>

      <StatusTracker currentStatus={paper.status} />

      {/* Decision Letter */}
      {paper.decisionLetter && (
        <div className="portal-card" style={{ borderLeft: '4px solid #4f46e5' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Editorial Decision Letter</h2>
            {paper.decisionDate && (
              <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
                Issued {new Date(paper.decisionDate).toLocaleDateString()}
              </span>
            )}
          </div>
          <p style={{ whiteSpace: 'pre-wrap', fontSize: '0.92rem', color: '#1e293b', lineHeight: 1.65 }}>
            {paper.decisionLetter}
          </p>
        </div>
      )}

      {/* Accepted Paper: PAY APC AND/OR GET YOUR JOURNAL */}
      {paper.status === 'accepted' && (
        <div
          className="portal-card"
          style={{
            border: '2px solid #059669',
            background: 'linear-gradient(135deg, #ffffff 0%, #ecfdf5 100%)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#065f46', marginBottom: '0.25rem' }}>
                Publication &amp; Hardcopy Journal Checkout
              </h2>
              <p style={{ fontSize: '0.84rem', color: '#047857' }}>
                {paper.apcPaid
                  ? 'Digital APC is paid. You can still order printed journal hardcopies if needed.'
                  : 'Your paper has been accepted! Complete your Digital APC payment and/or order printed hardcopy books.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPayModalOpen(true)}
              className="portal-btn portal-btn-primary"
              style={{ background: '#059669', fontWeight: 800 }}
            >
              PAY APC AND/OR GET YOUR JOURNAL
            </button>
          </div>

          {paymentOrders.length > 0 && (
            <div style={{ marginTop: '1rem', paddingTop: '0.9rem', borderTop: '1px solid #a7f3d0', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <strong style={{ fontSize: '0.82rem', color: '#065f46' }}>Completed Payments &amp; Orders:</strong>
              {paymentOrders.map((ord) => (
                <div
                  key={ord._id}
                  style={{
                    padding: '0.6rem 0.85rem',
                    borderRadius: '8px',
                    background: '#ffffff',
                    border: '1px solid #bbf7d0',
                    fontSize: '0.82rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                  }}
                >
                  <span>
                    <strong>₹{ord.totalAmount}</strong> —{' '}
                    {ord.includeApc ? 'Digital APC' : ''}
                    {ord.includeApc && ord.hardcopyCount > 0 ? ' + ' : ''}
                    {ord.hardcopyCount > 0 ? `${ord.hardcopyCount} Hardcopy` : ''}
                    {ord.postageAmount > 0 ? ` (+₹${ord.postageAmount} Postage)` : ''}
                  </span>
                  <span style={{ color: '#64748b', fontFamily: 'monospace' }}>
                    Payment ID: {ord.razorpayPaymentId}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <PayJournalModal
        isOpen={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        paper={paper}
        onPaymentSuccess={async () => {
          setPaymentNotice('Payment verified and confirmed! A receipt has been sent to your email.');
          await loadPaper();
        }}
      />

      {/* Upload Revision (only when revisions_requested) */}
      {paper.status === 'revisions_requested' && (
        <form onSubmit={handleRevisionUpload} className="portal-card" style={{ borderLeft: '4px solid #d97706', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.35rem' }}>
              Upload Revised Manuscript (v{(paper.currentVersion || 1) + 1})
              {paper.revisionType && (
                <span className="portal-tag" style={{ marginLeft: '0.5rem', background: '#fffbeb', color: '#92400e' }}>
                  {paper.revisionType === 'minor' ? 'Minor Revision' : 'Major Revision'}
                </span>
              )}
            </h2>
            <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
              Please upload your revised Word document (.doc or .docx), run <strong>CHECK AI AND PLAGIARISM</strong>, and submit. The previous manuscript file will be overwritten immediately.
              {paper.revisionDeadline && (
                <span style={{ display: 'block', marginTop: '0.3rem', fontWeight: 700, color: new Date() > new Date(paper.revisionDeadline) ? '#dc2626' : '#b45309' }}>
                  Revision Deadline: {new Date(paper.revisionDeadline).toLocaleDateString()}
                </span>
              )}
            </p>
          </div>

          <FileUpload onFileSelect={handleRevisionFileSelect} currentFile={revisionFile} />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            <span style={{ fontSize: '0.84rem', color: '#475569' }}>
              {revScreeningStatus || (revisionFile ? 'Click "CHECK AI AND PLAGIARISM" before submitting.' : 'Select a revised .doc or .docx file.')}
            </span>
            <button
              type="button"
              onClick={handleRevisionScreen}
              disabled={!revisionFile || revScreening}
              className="portal-btn portal-btn-outline"
              style={{ fontWeight: 700 }}
            >
              {revScreening ? 'Checking AI & Plagiarism...' : 'CHECK AI AND PLAGIARISM'}
            </button>
          </div>

          {revScreening && <ScreeningScanner active={revScreening} />}

          {revScreeningResult && (
            <div
              style={{
                padding: '0.9rem 1rem',
                borderRadius: '10px',
                background: revScreeningResult.passed ? '#f0fdf4' : '#fef2f2',
                border: `1px solid ${revScreeningResult.passed ? '#86efac' : '#fecaca'}`,
              }}
            >
              <strong style={{ color: revScreeningResult.passed ? '#166534' : '#991b1b', fontSize: '0.92rem' }}>
                {revScreeningResult.passed
                  ? 'Screening Passed! You may now submit your revised manuscript.'
                  : 'Screening Exceeded Limits — Please revise and re-check.'}
              </strong>
              <div style={{ fontSize: '0.84rem', color: '#334155', marginTop: '0.35rem' }}>
                AI: <strong>{revScreeningResult.aiPercentage}%</strong> (Max {revScreeningResult.aiCap}%) • Plagiarism:{' '}
                <strong>{revScreeningResult.plagiarismPercentage}%</strong> (Max {revScreeningResult.plagiarismCap}%)
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              className="portal-btn portal-btn-primary"
              disabled={
                !revisionFile ||
                !revScreeningToken ||
                !revScreeningResult?.passed ||
                uploadingRevision ||
                (paper.revisionDeadline && new Date() > new Date(paper.revisionDeadline))
              }
            >
              {uploadingRevision ? 'Uploading & Replacing File...' : 'Submit Revised Manuscript'}
            </button>
          </div>
        </form>
      )}

      {/* Peer Reviews Sent to Submitter Portal */}
      <div className="portal-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.35rem' }}>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>
            Peer Review Feedback
          </h2>
          {typeof paper.finalReviewScore === 'number' && (
            <span className="portal-tag" style={{ background: '#eef2ff', color: '#3730a3', fontWeight: 800 }}>
              Combined Average Score: {paper.finalReviewScore} / 100
            </span>
          )}
        </div>
        <p style={{ fontSize: '0.84rem', color: '#64748b', marginBottom: '1rem' }}>
          Anonymized reviewer comments and evaluation scores shared upon editorial decision.
        </p>

        {reviews.length === 0 ? (
          <div className="portal-alert info">
            <span>
              Peer review feedback will appear here once reviews are completed and an editorial decision is issued.
            </span>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {reviews.map((rev) => (
              <div key={rev._id} style={{ padding: '1.15rem', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.95rem', color: '#0f172a' }}>
                    {rev.reviewerLabel || 'Peer Reviewer'}
                  </span>
                </div>

                <ReviewDetailsBlock review={rev} showConfidential={false} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Authors & Version History */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.25rem' }}>
        <div className="portal-card">
          <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '0.75rem' }}>Authors</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {(paper.authors || []).map((a, idx) => (
              <div key={idx} style={{ fontSize: '0.88rem', paddingBottom: '0.5rem', borderBottom: idx < (paper.authors?.length || 0) - 1 ? '1px solid #f1f5f9' : 'none' }}>
                <div style={{ fontWeight: 700 }}>
                  {a.name} {idx === 0 && <span className="portal-tag">Main Author</span>}
                  {a.nationality && <span className="portal-tag" style={{ marginLeft: '0.35rem', background: '#eef2ff', color: '#4338ca' }}>{a.nationality}</span>}
                </div>
                {a.academicDesignation && (
                  <div style={{ color: '#475569', fontSize: '0.82rem' }}>{a.academicDesignation}</div>
                )}
                <div style={{ color: '#64748b', fontSize: '0.82rem' }}>
                  {a.affiliation || '—'} • {a.email || ''} {a.phone ? `• ${a.phoneCode ? `${a.phoneCode} ` : ''}${a.phone}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="portal-card">
          <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '0.75rem' }}>Manuscript Version History</h3>
          {paper.filesDeleted || (paper.files || []).length === 0 ? (
            <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
              Manuscript files have been deleted from storage and are no longer accessible.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {(paper.files || []).slice().reverse().map((f) => (
                <div key={f.version} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.6rem 0.75rem', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>Version {f.version}</div>
                    <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
                      {f.originalName} • {f.uploadedAt ? new Date(f.uploadedAt).toLocaleDateString() : ''}
                    </div>
                  </div>
                  <a
                    href={`/api/portal/papers/${paper._id}/download?version=${f.version}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="portal-btn portal-btn-outline portal-btn-sm"
                  >
                    Download
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
