'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import FileUpload from '../../components/FileUpload';
import ScreeningScanner from '../../components/ScreeningScanner';
import {
  uploadManuscriptFile,
  computeFileHash,
  extractManuscriptText,
} from '@/lib/portal/clientUpload';
import { COUNTRY_DIAL_CODES, ELIGIBLE_NATIONALITIES } from '@/lib/portal/countries';

const COUNTRY_CODE_LABELS = COUNTRY_DIAL_CODES.map((c) => `${c.name} (${c.code})`);

function SearchableOptionSelect({ value, options, placeholder, onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const filtered = options.filter((opt) =>
    opt.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div style={{ position: 'relative' }}>
      <input
        type="text"
        className="portal-input"
        value={open ? query : value}
        placeholder={placeholder}
        onFocus={() => {
          setQuery('');
          setOpen(true);
        }}
        onBlur={() => {
          setTimeout(() => setOpen(false), 160);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        required
      />
      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            maxHeight: '200px',
            overflowY: 'auto',
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: '10px',
            boxShadow: '0 12px 28px rgba(15, 23, 42, 0.14)',
            zIndex: 50,
          }}
        >
          {filtered.length === 0 ? (
            <div style={{ padding: '0.6rem 0.85rem', fontSize: '0.84rem', color: '#94a3b8' }}>
              No matching option found.
            </div>
          ) : (
            filtered.map((opt) => (
              <button
                key={opt}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(opt);
                  setQuery('');
                  setOpen(false);
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '0.55rem 0.85rem',
                  border: 'none',
                  background: opt === value ? '#eef2ff' : 'transparent',
                  color: '#0f172a',
                  fontSize: '0.86rem',
                  fontWeight: opt === value ? 700 : 500,
                  cursor: 'pointer',
                }}
              >
                {opt}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

const EMPTY_COAUTHOR = {
  name: '',
  email: '',
  phoneCountry: 'India (+91)',
  phoneCode: '+91',
  phone: '',
  nationality: 'India',
  academicDesignation: '',
  affiliation: '',
};

export default function SubmitPaperPage() {
  const router = useRouter();
  const [issues, setIssues] = useState([]);
  const [loadingIssues, setLoadingIssues] = useState(true);
  const [title, setTitle] = useState('');
  const [abstract, setAbstract] = useState('');
  const [keywords, setKeywords] = useState('');
  const [targetIssueId, setTargetIssueId] = useState('');
  const [mainAuthor, setMainAuthor] = useState({
    name: '',
    email: '',
    phoneCountry: 'India (+91)',
    phoneCode: '+91',
    phone: '',
    nationality: 'India',
    academicDesignation: '',
    affiliation: '',
  });
  const [coAuthors, setCoAuthors] = useState([]);
  const [file, setFile] = useState(null);
  const [screening, setScreening] = useState(false);
  const [screeningStatus, setScreeningStatus] = useState('');
  const [screeningResult, setScreeningResult] = useState(null);
  const [screeningToken, setScreeningToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [error, setError] = useState('');

  const isFormUnlocked = Boolean(screeningResult?.passed && screeningToken);

  const handleFileSelect = (selectedFile) => {
    setFile(selectedFile);
    setScreeningResult(null);
    setScreeningToken('');
    setError('');
  };

  const handleCheckAiAndPlag = async () => {
    setError('');
    if (!file) {
      setError('Please select your Word manuscript (.doc or .docx) first.');
      return;
    }

    setScreening(true);
    setScreeningResult(null);
    setScreeningToken('');
    try {
      setScreeningStatus('Reading manuscript text in-memory...');
      const [text, fileHash] = await Promise.all([
        extractManuscriptText(file),
        computeFileHash(file),
      ]);

      setScreeningStatus('Checking AI (≤ 5%) & Plagiarism (≤ 7%)...');
      const minScanDelay = new Promise((resolve) => setTimeout(resolve, 25000));
      const [res] = await Promise.all([
        fetch('/api/portal/screen-manuscript', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            fileHash,
            fileName: file.name,
          }),
        }),
        minScanDelay,
      ]);
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Failed to screen manuscript.');
        return;
      }

      setScreeningResult(data);
      if (data.passed && data.screeningToken) {
        setScreeningToken(data.screeningToken);
      } else {
        setScreeningToken('');
      }
    } catch (err) {
      setError(err?.message || 'Error while screening manuscript.');
    } finally {
      setScreening(false);
      setScreeningStatus('');
    }
  };

  useEffect(() => {
    async function loadInitial() {
      try {
        const [issRes, sessRes] = await Promise.all([
          fetch('/api/portal/admin/issues?status=open', { cache: 'no-store' }),
          fetch('/api/portal/auth/session', { cache: 'no-store' }),
        ]);
        const [issData, sessData] = await Promise.all([
          issRes.json(),
          sessRes.json(),
        ]);

        const openIssues = issData.issues || [];
        setIssues(openIssues);
        if (openIssues.length > 0) {
          setTargetIssueId(openIssues[0]._id);
        }

        if (sessData?.user) {
          setMainAuthor((prev) => ({
            name: prev.name || sessData.user.name || '',
            email: prev.email || sessData.user.email || '',
            phoneCountry: prev.phoneCountry || sessData.user.phoneCountry || 'India (+91)',
            phoneCode: prev.phoneCode || sessData.user.phoneCode || '+91',
            phone: prev.phone || sessData.user.phone || '',
            nationality: prev.nationality || 'India',
            academicDesignation:
              prev.academicDesignation || sessData.user.academicDesignation || '',
            affiliation: prev.affiliation || sessData.user.affiliation || '',
          }));
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingIssues(false);
      }
    }
    loadInitial();
  }, []);

  const updateMainAuthor = (field, value) => {
    if (field === 'phoneCountry') {
      const match = COUNTRY_DIAL_CODES.find((c) => `${c.name} (${c.code})` === value);
      setMainAuthor((prev) => ({
        ...prev,
        phoneCountry: value,
        phoneCode: match ? match.code : prev.phoneCode,
      }));
      return;
    }
    const maxLen = mainAuthor.phoneCode === '+91' ? 10 : 15;
    const clean = field === 'phone' ? value.replace(/\D/g, '').slice(0, maxLen) : value;
    setMainAuthor((prev) => ({ ...prev, [field]: clean }));
  };

  const addCoAuthor = () => {
    setCoAuthors((prev) => (prev.length >= 2 ? prev : [...prev, { ...EMPTY_COAUTHOR }]));
  };

  const updateCoAuthor = (idx, field, value) => {
    setCoAuthors((prev) =>
      prev.map((a, i) => {
        if (i !== idx) return a;
        if (field === 'phoneCountry') {
          const match = COUNTRY_DIAL_CODES.find((c) => `${c.name} (${c.code})` === value);
          return {
            ...a,
            phoneCountry: value,
            phoneCode: match ? match.code : a.phoneCode,
          };
        }
        const maxLen = a.phoneCode === '+91' ? 10 : 15;
        const clean = field === 'phone' ? value.replace(/\D/g, '').slice(0, maxLen) : value;
        return { ...a, [field]: clean };
      })
    );
  };

  const removeCoAuthor = (idx) => {
    setCoAuthors((prev) => prev.filter((_, i) => i !== idx));
  };

  const keywordTags = keywords
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  const abstractWordCount = abstract.trim()
    ? abstract.trim().split(/\s+/).length
    : 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!targetIssueId) {
      setError('Please select a target WISDOM Journal issue.');
      return;
    }

    if (abstractWordCount < 150 || abstractWordCount > 250) {
      setError(`Abstract must be between 150 and 250 words as per Call for Papers guidelines (currently ${abstractWordCount} words).`);
      return;
    }

    if (keywordTags.length === 0 || keywordTags.length > 5) {
      setError(`Please enter between 1 and 5 keywords (currently ${keywordTags.length}).`);
      return;
    }

    if (coAuthors.length > 2) {
      setError('You can add a maximum of 2 co-authors.');
      return;
    }

    if (
      !mainAuthor.name.trim() ||
      !mainAuthor.email.trim() ||
      !mainAuthor.phoneCountry.trim() ||
      !mainAuthor.phone.trim() ||
      !mainAuthor.nationality.trim() ||
      !mainAuthor.academicDesignation.trim() ||
      !mainAuthor.affiliation.trim()
    ) {
      setError(
        'Please complete all mandatory Main Author fields (Name, Email, Country & Mobile Number, Nationality, Academic Designation, and Institution Name).'
      );
      return;
    }

    const isValidPhone = (code, digits) =>
      code === '+91' ? /^\d{10}$/.test(digits) : /^\d{6,15}$/.test(digits);

    if (!isValidPhone(mainAuthor.phoneCode, mainAuthor.phone.trim())) {
      setError(
        mainAuthor.phoneCode === '+91'
          ? 'Main Author mobile number must be exactly 10 digits for India (+91).'
          : 'Main Author mobile number must be 6 to 15 digits.'
      );
      return;
    }

    for (let i = 0; i < coAuthors.length; i++) {
      const ca = coAuthors[i];
      if (
        !ca.name.trim() ||
        !ca.email.trim() ||
        !ca.phoneCountry.trim() ||
        !ca.phone.trim() ||
        !ca.nationality.trim() ||
        !ca.academicDesignation.trim() ||
        !ca.affiliation.trim()
      ) {
        setError(
          `Please complete all mandatory fields for Co-Author #${i + 1} (Name, Email, Country & Mobile Number, Nationality, Academic Designation, and Institution Name).`
        );
        return;
      }
      if (!isValidPhone(ca.phoneCode, ca.phone.trim())) {
        setError(
          ca.phoneCode === '+91'
            ? `Co-Author #${i + 1} mobile number must be exactly 10 digits for India (+91).`
            : `Co-Author #${i + 1} mobile number must be 6 to 15 digits.`
        );
        return;
      }
    }

    if (!file) {
      setError('Please attach your manuscript file (.doc or .docx).');
      return;
    }

    if (!isFormUnlocked) {
      setError(
        'Please run "CHECK AI AND PLAGIARISM" and pass both thresholds (AI ≤ 5%, Plagiarism ≤ 7%) before submitting.'
      );
      return;
    }

    setSubmitting(true);
    setUploadStatus('Starting upload...');
    try {
      const uploadedFile = await uploadManuscriptFile(file, setUploadStatus);

      setUploadStatus('Finalizing submission...');
      const res = await fetch('/api/portal/papers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          abstract: abstract.trim(),
          keywords,
          targetIssueId,
          mainAuthor,
          coAuthors,
          uploadedFile,
          screeningToken,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Submission failed.');
      } else {
        router.push(`/portal/dashboard/paper/${data.paper._id}?submitted=1`);
      }
    } catch (err) {
      setError(err?.message || 'Network error while submitting manuscript.');
    } finally {
      setSubmitting(false);
      setUploadStatus('');
    }
  };

  return (
    <div style={{ maxWidth: '900px', margin: '0 auto' }}>
      <div className="portal-page-header">
        <div>
          <h1 className="portal-page-title">Submit New Manuscript</h1>
          <p className="portal-page-subtitle">
            Complete the metadata below, select an open journal issue, and upload your PDF.
          </p>
        </div>
      </div>

      {error && (
        <div className="portal-alert error" style={{ marginBottom: '1.25rem' }}>
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {/* STEP 1: PRE-STORAGE AI & PLAGIARISM SCREENING GATE */}
        <div
          className="portal-card"
          style={{
            border: isFormUnlocked
              ? '2px solid #10b981'
              : screeningResult && !screeningResult.passed
                ? '2px solid #ef4444'
                : '2px solid #4f46e5',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.35rem' }}>
                Step 1: Manuscript Upload &amp; AI / Plagiarism Check *
              </h2>
              <p style={{ fontSize: '0.84rem', color: '#64748b' }}>
                Upload your Word manuscript (.doc or .docx) and click <strong>CHECK AI AND PLAGIARISM</strong>. Your file is screened in-memory before any storage upload. Limits: <strong>AI ≤ 5%</strong> and <strong>Plagiarism ≤ 7%</strong>.
              </p>
            </div>
            <span
              style={{
                padding: '0.3rem 0.75rem',
                borderRadius: '999px',
                fontSize: '0.75rem',
                fontWeight: 700,
                background: isFormUnlocked ? '#dcfce7' : '#fef3c7',
                color: isFormUnlocked ? '#166534' : '#92400e',
                whiteSpace: 'nowrap',
              }}
            >
              {isFormUnlocked ? 'Form Unlocked' : 'Form Locked Until Passed'}
            </span>
          </div>

          <FileUpload onFileSelect={handleFileSelect} currentFile={file} />

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', marginTop: '1rem' }}>
            <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
              {screeningStatus || (file ? 'Click "CHECK AI AND PLAGIARISM" to verify your manuscript.' : 'Select a .doc or .docx file to begin.')}
            </span>
            <button
              type="button"
              onClick={handleCheckAiAndPlag}
              disabled={!file || screening}
              className="portal-btn portal-btn-primary"
              style={{
                background: '#4f46e5',
                opacity: !file || screening ? 0.6 : 1,
                cursor: !file || screening ? 'not-allowed' : 'pointer',
              }}
            >
              {screening ? 'Checking AI & Plagiarism...' : 'CHECK AI AND PLAGIARISM'}
            </button>
          </div>

          {screening && (
            <ScreeningScanner fileName={file?.name} durationMs={25000} />
          )}

          {screeningResult && (
            <div
              style={{
                marginTop: '1.15rem',
                padding: '1rem 1.15rem',
                borderRadius: '12px',
                background: screeningResult.passed ? '#f0fdf4' : '#fef2f2',
                border: `1px solid ${screeningResult.passed ? '#86efac' : '#fecaca'}`,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                <strong style={{ color: screeningResult.passed ? '#166534' : '#991b1b', fontSize: '0.95rem' }}>
                  {screeningResult.passed
                    ? 'Screening Passed — All Form Fields Unlocked'
                    : 'Submission Rejected — Thresholds Exceeded (Form Remains Locked)'}
                </strong>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem' }}>
                <div
                  style={{
                    padding: '0.75rem 0.9rem',
                    borderRadius: '10px',
                    background: '#ffffff',
                    border: `1px solid ${screeningResult.aiPercentage <= screeningResult.aiCap ? '#bbf7d0' : '#fca5a5'}`,
                  }}
                >
                  <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>
                    AI Content Detected (Max {screeningResult.aiCap}%)
                  </div>
                  <div
                    style={{
                      fontSize: '1.35rem',
                      fontWeight: 800,
                      color: screeningResult.aiPercentage <= screeningResult.aiCap ? '#15803d' : '#dc2626',
                      marginTop: '0.15rem',
                    }}
                  >
                    {screeningResult.aiPercentage}%{' '}
                    <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                      ({screeningResult.aiPercentage <= screeningResult.aiCap ? 'PASS' : 'EXCEEDED'})
                    </span>
                  </div>
                </div>

                <div
                  style={{
                    padding: '0.75rem 0.9rem',
                    borderRadius: '10px',
                    background: '#ffffff',
                    border: `1px solid ${screeningResult.plagiarismPercentage <= screeningResult.plagiarismCap ? '#bbf7d0' : '#fca5a5'}`,
                  }}
                >
                  <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>
                    Plagiarism Detected (Max {screeningResult.plagiarismCap}%)
                  </div>
                  <div
                    style={{
                      fontSize: '1.35rem',
                      fontWeight: 800,
                      color: screeningResult.plagiarismPercentage <= screeningResult.plagiarismCap ? '#15803d' : '#dc2626',
                      marginTop: '0.15rem',
                    }}
                  >
                    {screeningResult.plagiarismPercentage}%{' '}
                    <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                      ({screeningResult.plagiarismPercentage <= screeningResult.plagiarismCap ? 'PASS' : 'EXCEEDED'})
                    </span>
                  </div>
                </div>
              </div>

              {!screeningResult.passed && (
                <p style={{ fontSize: '0.82rem', color: '#991b1b', marginTop: '0.75rem', fontWeight: 500 }}>
                  Your manuscript was not uploaded to storage. Please revise your document to bring AI ≤ {screeningResult.aiCap}% and Plagiarism ≤ {screeningResult.plagiarismCap}%, then upload and run <strong>CHECK AI AND PLAGIARISM</strong> again.
                </p>
              )}

              {Array.isArray(screeningResult.matchedSources) && screeningResult.matchedSources.length > 0 && (
                <div style={{ marginTop: '0.75rem', fontSize: '0.78rem', color: '#475569' }}>
                  <strong>Top Similar Sources Found:</strong>
                  <ul style={{ marginTop: '0.3rem', paddingLeft: '1.1rem' }}>
                    {screeningResult.matchedSources.map((src, idx) => (
                      <li key={idx}>
                        [{src.source}] {src.title} ({src.similarity}% overlap)
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* LOCKED WRAPPER FOR ALL REMAINING FORM SECTIONS */}
        <fieldset
          disabled={!isFormUnlocked}
          style={{
            border: 'none',
            padding: 0,
            margin: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '1.5rem',
            opacity: isFormUnlocked ? 1 : 0.45,
            pointerEvents: isFormUnlocked ? 'auto' : 'none',
            transition: 'opacity 0.25s ease',
          }}
        >
        {/* Section 1: Active Target Issue (Auto-Synced) */}
        <div className="portal-card">
          {loadingIssues ? (
            <div className="portal-skeleton" style={{ height: '48px' }} />
          ) : issues.length === 0 ? (
            <div className="portal-alert warning">
              <span>
                No journal issues are currently open for submission. Please check back soon or contact the editorial office.
              </span>
            </div>
          ) : (() => {
            const activeIssue = issues.find((i) => i._id === targetIssueId) || issues[0];
            return (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <span
                    style={{
                      width: '10px',
                      height: '10px',
                      borderRadius: '50%',
                      background: 'var(--portal-success, #059669)',
                      boxShadow: '0 0 0 4px rgba(5, 150, 105, 0.14)',
                      flexShrink: 0,
                    }}
                  />
                  <span
                    style={{
                      fontSize: '0.95rem',
                      fontWeight: 800,
                      letterSpacing: '0.04em',
                      color: 'var(--portal-text-primary, #0f172a)',
                    }}
                  >
                    SUBMITTING TO VOLUME {activeIssue.volume} ISSUE {activeIssue.issue}
                  </span>
                </div>
                {activeIssue.submissionDeadline && (
                  <span
                    style={{
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      color: 'var(--portal-primary, #4f46e5)',
                      background: 'var(--portal-primary-soft, #eef2ff)',
                      padding: '0.25rem 0.7rem',
                      borderRadius: '999px',
                    }}
                  >
                    Deadline: {new Date(activeIssue.submissionDeadline).toLocaleDateString()}
                  </span>
                )}
              </div>
            );
          })()}
        </div>

        {/* Section 2: Paper Metadata */}
        <div className="portal-card" style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>2. Manuscript Details</h2>

          <div>
            <label className="portal-label">Manuscript Title *</label>
            <input
              type="text"
              className="portal-input"
              placeholder="Enter full title of your research paper"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
              <label className="portal-label" style={{ marginBottom: 0 }}>Abstract (150–250 words) *</label>
              <span
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  color:
                    (abstractWordCount > 0 && abstractWordCount < 150) || abstractWordCount > 250
                      ? '#dc2626'
                      : abstractWordCount >= 150
                        ? '#059669'
                        : '#64748b',
                }}
              >
                {abstractWordCount} / 250 words (min 150)
              </span>
            </div>
            <textarea
              className="portal-textarea"
              rows={6}
              placeholder="Paste or type your structured abstract (150–250 words)..."
              value={abstract}
              onChange={(e) => setAbstract(e.target.value)}
              required
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
              <label className="portal-label" style={{ marginBottom: 0 }}>Keywords (comma-separated, max 5) *</label>
              <span
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  color: keywordTags.length > 5 ? '#dc2626' : '#64748b',
                }}
              >
                {keywordTags.length} / 5 keywords
              </span>
            </div>
            <input
              type="text"
              className="portal-input"
              placeholder="e.g. Constitutional Law, AI Governance, Machine Learning, Ethics, Privacy"
              value={keywords}
              onChange={(e) => {
                const raw = e.target.value;
                const parts = raw.split(',');
                if (parts.length > 5) {
                  setKeywords(parts.slice(0, 5).join(','));
                } else {
                  setKeywords(raw);
                }
              }}
              required
            />
            {keywordTags.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.55rem' }}>
                {keywordTags.map((tag, i) => (
                  <span key={i} className="portal-tag">
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Section 3: Main Author Details */}
        <div className="portal-card" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>3. Main / Corresponding Author Details *</h2>
            <p style={{ fontSize: '0.82rem', color: '#64748b' }}>
              All fields below are mandatory for the primary submitting author.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.85rem' }}>
            <div>
              <label className="portal-label">Full Name *</label>
              <input
                type="text"
                className="portal-input"
                placeholder="Dr. Aarav Sen"
                value={mainAuthor.name}
                onChange={(e) => updateMainAuthor('name', e.target.value)}
                required
              />
            </div>

            <div>
              <label className="portal-label">Email Address *</label>
              <input
                type="email"
                className="portal-input"
                placeholder="aarav.sen@university.edu"
                value={mainAuthor.email}
                onChange={(e) => updateMainAuthor('email', e.target.value)}
                required
              />
            </div>

            <div>
              <label className="portal-label">Country (with Code) *</label>
              <SearchableOptionSelect
                value={mainAuthor.phoneCountry}
                options={COUNTRY_CODE_LABELS}
                placeholder="Search country or code..."
                onChange={(val) => updateMainAuthor('phoneCountry', val)}
              />
            </div>

            <div>
              <label className="portal-label">
                Mobile Number ({mainAuthor.phoneCode === '+91' ? '10 digits' : '6–15 digits'}) *
              </label>
              <div style={{ display: 'flex', alignItems: 'stretch' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '0 0.75rem',
                    background: '#f1f5f9',
                    border: '1px solid var(--portal-border, #cbd5e1)',
                    borderRight: 'none',
                    borderRadius: '10px 0 0 10px',
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    color: '#334155',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {mainAuthor.phoneCode || '+91'}
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={mainAuthor.phoneCode === '+91' ? 10 : 15}
                  className="portal-input"
                  style={{ borderRadius: '0 10px 10px 0', flex: 1 }}
                  placeholder={mainAuthor.phoneCode === '+91' ? '9876543210' : 'Mobile number'}
                  value={mainAuthor.phone}
                  onChange={(e) => updateMainAuthor('phone', e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label className="portal-label">Author Nationality *</label>
              <SearchableOptionSelect
                value={mainAuthor.nationality}
                options={ELIGIBLE_NATIONALITIES}
                placeholder="Search country..."
                onChange={(val) => updateMainAuthor('nationality', val)}
              />
            </div>

            <div>
              <label className="portal-label">Academic Designation *</label>
              <input
                type="text"
                className="portal-input"
                placeholder="e.g. Assistant Professor, PhD Scholar"
                value={mainAuthor.academicDesignation}
                onChange={(e) => updateMainAuthor('academicDesignation', e.target.value)}
                required
              />
            </div>

            <div style={{ gridColumn: '1 / -1' }}>
              <label className="portal-label">Institution Name *</label>
              <input
                type="text"
                className="portal-input"
                placeholder="e.g. University of Calcutta"
                value={mainAuthor.affiliation}
                onChange={(e) => updateMainAuthor('affiliation', e.target.value)}
                required
              />
            </div>
          </div>
        </div>

        {/* Section 4: Co-Authors (Optional, all fields mandatory when added) */}
        <div className="portal-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.6rem' }}>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>4. Co-Authors (Optional, Max 2)</h2>
              <p style={{ fontSize: '0.82rem', color: '#64748b' }}>
                You can add up to 2 co-authors. All fields are mandatory.
              </p>
            </div>
            <button
              type="button"
              onClick={addCoAuthor}
              disabled={coAuthors.length >= 2}
              className="portal-btn portal-btn-outline portal-btn-sm"
              style={{
                opacity: coAuthors.length >= 2 ? 0.5 : 1,
                cursor: coAuthors.length >= 2 ? 'not-allowed' : 'pointer',
              }}
            >
              {coAuthors.length >= 2 ? 'Max 2 Co-Authors Added' : '+ Add Co-Author'}
            </button>
          </div>

          {coAuthors.length === 0 ? (
            <p style={{ fontSize: '0.85rem', color: '#94a3b8' }}>No co-authors added.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {coAuthors.map((author, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '1rem',
                    borderRadius: '12px',
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.85rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0f172a' }}>
                      Co-Author #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeCoAuthor(idx)}
                      className="portal-btn portal-btn-ghost portal-btn-sm"
                      style={{ color: '#dc2626' }}
                    >
                      Remove
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.75rem' }}>
                    <div>
                      <label className="portal-label">Full Name *</label>
                      <input
                        type="text"
                        className="portal-input"
                        placeholder="Full Name"
                        value={author.name}
                        onChange={(e) => updateCoAuthor(idx, 'name', e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <label className="portal-label">Email *</label>
                      <input
                        type="email"
                        className="portal-input"
                        placeholder="Email Address"
                        value={author.email}
                        onChange={(e) => updateCoAuthor(idx, 'email', e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <label className="portal-label">Country (with Code) *</label>
                      <SearchableOptionSelect
                        value={author.phoneCountry}
                        options={COUNTRY_CODE_LABELS}
                        placeholder="Search country or code..."
                        onChange={(val) => updateCoAuthor(idx, 'phoneCountry', val)}
                      />
                    </div>
                    <div>
                      <label className="portal-label">
                        Mobile Number ({author.phoneCode === '+91' ? '10 digits' : '6–15 digits'}) *
                      </label>
                      <div style={{ display: 'flex', alignItems: 'stretch' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            padding: '0 0.75rem',
                            background: '#f1f5f9',
                            border: '1px solid var(--portal-border, #cbd5e1)',
                            borderRight: 'none',
                            borderRadius: '10px 0 0 10px',
                            fontSize: '0.88rem',
                            fontWeight: 700,
                            color: '#334155',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {author.phoneCode || '+91'}
                        </span>
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={author.phoneCode === '+91' ? 10 : 15}
                          className="portal-input"
                          style={{ borderRadius: '0 10px 10px 0', flex: 1 }}
                          placeholder={author.phoneCode === '+91' ? '9876543210' : 'Mobile number'}
                          value={author.phone}
                          onChange={(e) => updateCoAuthor(idx, 'phone', e.target.value)}
                          required
                        />
                      </div>
                    </div>
                    <div>
                      <label className="portal-label">Author Nationality *</label>
                      <SearchableOptionSelect
                        value={author.nationality}
                        options={ELIGIBLE_NATIONALITIES}
                        placeholder="Search country..."
                        onChange={(val) => updateCoAuthor(idx, 'nationality', val)}
                      />
                    </div>
                    <div>
                      <label className="portal-label">Academic Designation *</label>
                      <input
                        type="text"
                        className="portal-input"
                        placeholder="e.g. Associate Professor"
                        value={author.academicDesignation}
                        onChange={(e) =>
                          updateCoAuthor(idx, 'academicDesignation', e.target.value)
                        }
                        required
                      />
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label className="portal-label">Institution Name *</label>
                      <input
                        type="text"
                        className="portal-input"
                        placeholder="Institution / University Name"
                        value={author.affiliation}
                        onChange={(e) => updateCoAuthor(idx, 'affiliation', e.target.value)}
                        required
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 5: Final Submission */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.85rem' }}>
          {uploadStatus && (
            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#4f46e5' }}>
              {uploadStatus}
            </span>
          )}
          <button
            type="button"
            onClick={() => router.push('/portal/dashboard')}
            className="portal-btn portal-btn-outline"
            style={{ pointerEvents: 'auto' }}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="portal-btn portal-btn-primary"
            disabled={!isFormUnlocked || submitting || issues.length === 0}
          >
            {submitting ? uploadStatus || 'Submitting...' : 'Submit Manuscript'}
          </button>
        </div>
        </fieldset>
      </form>
    </div>
  );
}
