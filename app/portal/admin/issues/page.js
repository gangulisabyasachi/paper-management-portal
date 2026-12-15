'use client';

import { useEffect, useState } from 'react';
import StatusBadge from '../../components/StatusBadge';
import Modal from '../../components/Modal';
import EmptyState from '../../components/EmptyState';

const EMPTY_FORM = {
  volume: '',
  issue: '',
  title: '',
  description: '',
  status: 'open',
  submissionDeadline: '',
  reviewDeadline: '',
  publishedDate: '',
  editorInChief: '',
};

export default function AdminIssuesPage() {
  const [issues, setIssues] = useState([]);
  const [editors, setEditors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [iRes, eRes] = await Promise.all([
        fetch('/api/portal/admin/issues', { cache: 'no-store' }),
        fetch('/api/portal/admin/users?role=editor', { cache: 'no-store' }),
      ]);
      const [iData, eData] = await Promise.all([iRes.json(), eRes.json()]);
      setIssues(iData.issues || []);
      setEditors(eData.users || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError('');
    setModalOpen(true);
  };

  const openEdit = (iss) => {
    setEditingId(iss._id);
    setForm({
      volume: iss.volume || '',
      issue: iss.issue || '',
      title: iss.title || '',
      description: iss.description || '',
      status: iss.status || 'open',
      submissionDeadline: iss.submissionDeadline
        ? new Date(iss.submissionDeadline).toISOString().slice(0, 10)
        : '',
      reviewDeadline: iss.reviewDeadline
        ? new Date(iss.reviewDeadline).toISOString().slice(0, 10)
        : '',
      publishedDate: iss.publishedDate
        ? new Date(iss.publishedDate).toISOString().slice(0, 10)
        : '',
      editorInChief: iss.editorInChief?._id || '',
    });
    setError('');
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const url = editingId
        ? `/api/portal/admin/issues/${editingId}`
        : '/api/portal/admin/issues';
      const method = editingId ? 'PATCH' : 'POST';
      const payload = {
        ...form,
        volume: Number(form.volume),
        issue: Number(form.issue),
        editorInChief: form.editorInChief || null,
      };
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to save issue.');
      } else {
        setModalOpen(false);
        setNotice(editingId ? 'Journal issue updated.' : 'New journal issue created.');
        await loadData();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleInactive = async (iss) => {
    const nextStatus = iss.status === 'inactive' ? 'open' : 'inactive';
    setNotice('');
    const res = await fetch(`/api/portal/admin/issues/${iss._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Could not update issue status.');
    } else {
      setNotice(
        nextStatus === 'inactive'
          ? 'Issue marked as inactive.'
          : 'Issue marked as open/active.'
      );
      await loadData();
    }
  };

  const handleDelete = (iss) => {
    setDeleteTarget(iss);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const iss = deleteTarget;
    const hasPapers = (iss.paperCount || 0) > 0;
    const alertMsg = hasPapers
      ? `FINAL CONFIRMATION: Permanently delete all paper PDFs/manuscript files for "${iss.title || `Vol ${iss.volume} Issue ${iss.issue}`}" from the file storage server?\n\nThis cannot be undone.`
      : `FINAL CONFIRMATION: Permanently delete empty issue "${iss.title || `Vol ${iss.volume} Issue ${iss.issue}`}"?`;

    if (!window.confirm(alertMsg)) return;

    setDeleting(true);
    setNotice('');
    try {
      const res = await fetch(`/api/portal/admin/issues/${iss._id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        setNotice(data.error || 'Could not delete issue.');
      } else if (data.deletedIssue) {
        setNotice('Issue deleted.');
        setDeleteTarget(null);
        await loadData();
      } else {
        setNotice(
          `Deleted ${data.deletedFilesCount || 0} manuscript file(s) across ${data.papersAffected || 0} paper(s). Issue marked inactive and paper details preserved.`
        );
        setDeleteTarget(null);
        await loadData();
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="portal-page-title">Journal Volumes & Issues</h1>
          <p className="portal-page-subtitle">
            Configure open submission calls (e.g. WISDOM Journal Vol 2 Issue 2), deadlines, and Editors-in-Chief.
          </p>
        </div>
        <button type="button" className="portal-btn portal-btn-primary" onClick={openCreate}>
          + Create New Issue
        </button>
      </div>

      {notice && <div className="portal-alert info"><span>{notice}</span></div>}

      {loading ? (
        <div className="portal-skeleton" style={{ height: '220px' }} />
      ) : issues.length === 0 ? (
        <EmptyState
          title="No journal issues created yet"
          description="Create your first open volume & issue so submitters can select it when uploading papers."
          action={{ label: 'Create First Issue', onClick: openCreate }}
        />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1.25rem' }}>
          {issues.map((iss) => (
            <div key={iss._id} className="portal-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                <div>
                  <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#4f46e5', textTransform: 'uppercase' }}>
                    Volume {iss.volume} • Issue {iss.issue}
                  </span>
                  <h3 style={{ fontSize: '1.12rem', fontWeight: 800, color: '#0f172a', marginTop: '0.15rem' }}>
                    {iss.title || `WISDOM Journal Vol ${iss.volume} Issue ${iss.issue}`}
                  </h3>
                </div>
                <StatusBadge status={iss.status} />
              </div>

              {iss.description && (
                <p style={{ fontSize: '0.85rem', color: '#475569' }}>{iss.description}</p>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.82rem', color: '#64748b', background: '#f8fafc', padding: '0.75rem', borderRadius: '10px' }}>
                <div>
                  <strong>Submissions:</strong> {iss.paperCount || 0} paper(s)
                  {iss.filesPurged && (
                    <span
                      style={{
                        marginLeft: '0.45rem',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        color: '#dc2626',
                        background: '#fee2e2',
                        padding: '0.1rem 0.45rem',
                        borderRadius: '999px',
                      }}
                    >
                      Files Deleted
                    </span>
                  )}
                </div>
                <div>
                  <strong>Submission Deadline:</strong>{' '}
                  {iss.submissionDeadline ? new Date(iss.submissionDeadline).toLocaleDateString() : 'Not set'}
                </div>
                <div>
                  <strong>Publishing Date:</strong>{' '}
                  {iss.publishedDate
                    ? `${new Date(iss.publishedDate).toLocaleDateString()} (Hard cutoff: ${new Date(new Date(iss.publishedDate).getTime() - 15 * 24 * 60 * 60 * 1000).toLocaleDateString()})`
                    : 'Not set'}
                </div>
                <div>
                  <strong>Default Review Deadline:</strong>{' '}
                  {iss.reviewDeadline ? new Date(iss.reviewDeadline).toLocaleDateString() : '14 days from assignment'}
                </div>
                <div>
                  <strong>Editor-in-Chief:</strong>{' '}
                  {iss.editorInChief ? iss.editorInChief.name : 'Unassigned'}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: 'auto', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="portal-btn portal-btn-outline portal-btn-sm"
                  style={{
                    color: iss.status === 'inactive' ? '#059669' : '#d97706',
                    borderColor: iss.status === 'inactive' ? '#a7f3d0' : '#fde68a',
                  }}
                  onClick={() => handleToggleInactive(iss)}
                >
                  {iss.status === 'inactive' ? 'Make Active' : 'Make Inactive'}
                </button>
                <button
                  type="button"
                  className="portal-btn portal-btn-ghost portal-btn-sm"
                  style={{ color: '#dc2626', opacity: iss.filesPurged ? 0.5 : 1 }}
                  disabled={Boolean(iss.filesPurged)}
                  onClick={() => handleDelete(iss)}
                  title={iss.filesPurged ? 'Paper files already deleted' : 'Delete issue / purge paper files'}
                >
                  {iss.filesPurged ? 'Files Deleted' : 'Delete'}
                </button>
                <button
                  type="button"
                  className="portal-btn portal-btn-outline portal-btn-sm"
                  onClick={() => openEdit(iss)}
                >
                  Edit Issue
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Journal Issue' : 'Create Journal Issue'}
      >
        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {error && <div className="portal-alert error"><span>{error}</span></div>}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
            <div>
              <label className="portal-label">Volume Number *</label>
              <input
                type="number"
                className="portal-input"
                min="1"
                value={form.volume}
                onChange={(e) => {
                  const nextVol = e.target.value;
                  setForm((p) => {
                    const autoOld =
                      p.volume && p.issue
                        ? `WISDOM Journal Vol ${p.volume} Issue ${p.issue}`
                        : '';
                    const shouldAuto = !p.title || p.title === autoOld;
                    const nextTitle =
                      shouldAuto && nextVol && p.issue
                        ? `WISDOM Journal Vol ${nextVol} Issue ${p.issue}`
                        : shouldAuto
                          ? ''
                          : p.title;
                    return { ...p, volume: nextVol, title: nextTitle };
                  });
                }}
                required
              />
            </div>
            <div>
              <label className="portal-label">Issue Number *</label>
              <input
                type="number"
                className="portal-input"
                min="1"
                value={form.issue}
                onChange={(e) => {
                  const nextIssue = e.target.value;
                  setForm((p) => {
                    const autoOld =
                      p.volume && p.issue
                        ? `WISDOM Journal Vol ${p.volume} Issue ${p.issue}`
                        : '';
                    const shouldAuto = !p.title || p.title === autoOld;
                    const nextTitle =
                      shouldAuto && p.volume && nextIssue
                        ? `WISDOM Journal Vol ${p.volume} Issue ${nextIssue}`
                        : shouldAuto
                          ? ''
                          : p.title;
                    return { ...p, issue: nextIssue, title: nextTitle };
                  });
                }}
                required
              />
            </div>
          </div>

          <div>
            <label className="portal-label">Display Title (Auto-generated)</label>
            <input
              type="text"
              className="portal-input"
              placeholder="Auto-generated: WISDOM Journal Vol X Issue Y"
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
            />
          </div>

          <div>
            <label className="portal-label">Description / Call Scope</label>
            <textarea
              className="portal-textarea"
              rows={3}
              placeholder="Multidisciplinary call for papers..."
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
            <div>
              <label className="portal-label">Submission Deadline</label>
              <input
                type="date"
                className="portal-input"
                value={form.submissionDeadline}
                onChange={(e) => setForm((p) => ({ ...p, submissionDeadline: e.target.value }))}
              />
            </div>
            <div>
              <label className="portal-label">Review Deadline (Auto: 14 days before publishing date)</label>
              <input
                type="date"
                className="portal-input"
                value={form.reviewDeadline}
                onChange={(e) => setForm((p) => ({ ...p, reviewDeadline: e.target.value }))}
              />
            </div>
          </div>

          <div>
            <label className="portal-label">Publishing Date (sets hard cutoff 15 days prior &amp; review deadline 14 days prior)</label>
            <input
              type="date"
              className="portal-input"
              value={form.publishedDate}
              onChange={(e) => {
                const nextPub = e.target.value;
                let autoRev = '';
                if (nextPub) {
                  const d = new Date(`${nextPub}T00:00:00Z`);
                  if (!Number.isNaN(d.getTime())) {
                    d.setUTCDate(d.getUTCDate() - 14);
                    autoRev = d.toISOString().slice(0, 10);
                  }
                }
                setForm((p) => ({
                  ...p,
                  publishedDate: nextPub,
                  reviewDeadline: autoRev,
                }));
              }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
            <div>
              <label className="portal-label">Status</label>
              <select
                className="portal-select"
                value={form.status}
                onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
              >
                <option value="open">Open for Submissions</option>
                <option value="inactive">Inactive</option>
                <option value="closed">Closed</option>
                <option value="archived">Archived</option>
              </select>
            </div>
            <div>
              <label className="portal-label">Assign Editor-in-Chief</label>
              <select
                className="portal-select"
                value={form.editorInChief}
                onChange={(e) => setForm((p) => ({ ...p, editorInChief: e.target.value }))}
              >
                <option value="">None (Admin Managed)</option>
                {editors.map((ed) => (
                  <option key={ed._id} value={ed._id}>
                    {ed.name} ({ed.email})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.5rem' }}>
            <button type="button" className="portal-btn portal-btn-outline" onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="portal-btn portal-btn-primary" disabled={saving}>
              {saving ? 'Saving...' : editingId ? 'Update Issue' : 'Create Issue'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Confirm Delete"
      >
        {deleteTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div
              className="portal-alert warning"
              style={{ margin: 0 }}
            >
              <span>
                {(deleteTarget.paperCount || 0) > 0
                  ? `This will permanently delete all paper PDFs/manuscript files (${deleteTarget.paperCount} paper(s)) for "${deleteTarget.title || `Vol ${deleteTarget.volume} Issue ${deleteTarget.issue}`}" from the file storage server. Paper metadata, author details, and issue details will be kept, but files will no longer be accessible.`
                  : `This will permanently delete the empty issue "${deleteTarget.title || `Vol ${deleteTarget.volume} Issue ${deleteTarget.issue}`}".`}
              </span>
            </div>
            <p style={{ fontSize: '0.88rem', color: '#475569', margin: 0 }}>
              Click <strong>Proceed to Final Confirmation</strong> below. You will be asked for a second confirmation in a browser alert before any deletion occurs.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.25rem' }}>
              <button
                type="button"
                className="portal-btn portal-btn-outline"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="portal-btn portal-btn-primary"
                style={{ background: '#dc2626', borderColor: '#dc2626' }}
                disabled={deleting}
                onClick={confirmDelete}
              >
                {deleting ? 'Deleting...' : 'Proceed to Final Confirmation'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
