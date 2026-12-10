'use client';

import { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import SearchBar from '../../components/SearchBar';
import StatusBadge from '../../components/StatusBadge';

export default function AdminPaymentsPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('paid');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadOrders() {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`/api/portal/admin/payments?status=${statusFilter}`, {
          cache: 'no-store',
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Failed to load payment orders.');
        } else {
          setOrders(data.orders || []);
        }
      } catch {
        setError('Network error loading payment orders.');
      } finally {
        setLoading(false);
      }
    }
    loadOrders();
  }, [statusFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter((o) => {
      const firstAuthor = o.paper?.authors?.[0] || {};
      const addrText = (o.shippingAddresses?.length ? o.shippingAddresses : o.shippingAddress ? [o.shippingAddress] : [])
        .map((a) => `${a?.recipientName || ''} ${a?.addressLine || ''} ${a?.city || ''} ${a?.country || ''}`)
        .join(' ')
        .toLowerCase();
      return (
        o.paperId?.toLowerCase().includes(q) ||
        o.paper?.title?.toLowerCase().includes(q) ||
        o.user?.name?.toLowerCase().includes(q) ||
        o.user?.email?.toLowerCase().includes(q) ||
        firstAuthor.name?.toLowerCase().includes(q) ||
        firstAuthor.email?.toLowerCase().includes(q) ||
        o.razorpayPaymentId?.toLowerCase().includes(q) ||
        o.razorpayOrderId?.toLowerCase().includes(q) ||
        addrText.includes(q)
      );
    });
  }, [orders, search]);

  const stats = useMemo(() => {
    const paid = orders.filter((o) => o.status === 'paid');
    const revenue = paid.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const books = paid.reduce((sum, o) => sum + (o.hardcopyCount || 0), 0);
    return { paidCount: paid.length, revenue, books };
  }, [orders]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="portal-page-title">Payments &amp; Hardcopy Orders</h1>
          <p className="portal-page-subtitle">
            Complete log of APC payments, hardcopy book quantities, delivery addresses, and Razorpay transaction IDs.
          </p>
        </div>
      </div>

      {/* Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
        <div className="portal-card" style={{ padding: '1.15rem 1.25rem' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
            Total Collected
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#059669', marginTop: '0.25rem' }}>
            ₹{stats.revenue}
          </div>
        </div>
        <div className="portal-card" style={{ padding: '1.15rem 1.25rem' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
            Paid Transactions
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#4f46e5', marginTop: '0.25rem' }}>
            {stats.paidCount}
          </div>
        </div>
        <div className="portal-card" style={{ padding: '1.15rem 1.25rem' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
            Hardcopy Books Ordered
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#0f172a', marginTop: '0.25rem' }}>
            {stats.books}
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="portal-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        <div className="portal-tabs">
          {[
            { key: 'paid', label: 'Paid Orders' },
            { key: 'all', label: 'All (Incl. Created/Pending)' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`portal-tab ${statusFilter === tab.key ? 'active' : ''}`}
              onClick={() => setStatusFilter(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <SearchBar
          placeholder="Search by Paper ID, name, email, Razorpay Payment/Order ID, city, or country..."
          value={search}
          onSearch={setSearch}
        />
      </div>

      {error && (
        <div className="portal-alert error">
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="portal-skeleton" style={{ height: '240px' }} />
      ) : filtered.length === 0 ? (
        <div className="portal-card" style={{ textAlign: 'center', color: '#64748b', padding: '2.5rem' }}>
          No payment orders found.
        </div>
      ) : (
        <div className="portal-table-container">
          <table className="portal-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Paper ID</th>
                <th>Name &amp; Email</th>
                <th>Contact Details</th>
                <th>Delivery Address</th>
                <th>Qty</th>
                <th>Amount &amp; Breakdown</th>
                <th>Razorpay Txn IDs</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((ord) => {
                const firstAuthor = ord.paper?.authors?.[0] || {};
                const payerName = firstAuthor.name || ord.user?.name || '—';
                const payerEmail = firstAuthor.email || ord.user?.email || '—';
                const payerPhone = firstAuthor.phone
                  ? `${firstAuthor.phoneCode ? `${firstAuthor.phoneCode} ` : ''}${firstAuthor.phone}`
                  : ord.user?.phone
                    ? `${ord.user.phoneCode ? `${ord.user.phoneCode} ` : ''}${ord.user.phone}`
                    : '—';
                const addresses =
                  ord.shippingAddresses?.length > 0
                    ? ord.shippingAddresses
                    : ord.shippingAddress
                      ? [ord.shippingAddress]
                      : [];
                const displayDate = ord.paidAt || ord.createdAt;

                return (
                  <tr key={ord._id}>
                    <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                      <div>{new Date(displayDate).toLocaleDateString()}</div>
                      <div style={{ color: '#64748b', fontSize: '0.72rem' }}>
                        {new Date(displayDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                      <div style={{ marginTop: '0.25rem' }}>
                        <StatusBadge status={ord.status === 'paid' ? 'accepted' : 'submitted'} />
                      </div>
                    </td>

                    <td>
                      {ord.paper?._id ? (
                        <Link
                          href={`/portal/admin/paper/${ord.paper._id}`}
                          style={{
                            fontFamily: 'monospace',
                            fontWeight: 800,
                            color: '#4f46e5',
                            textDecoration: 'none',
                          }}
                        >
                          {ord.paperId}
                        </Link>
                      ) : (
                        <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{ord.paperId}</span>
                      )}
                      <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.2rem' }}>
                        {ord.nationalityTier} Tier
                      </div>
                    </td>

                    <td>
                      <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>{payerName}</div>
                      <div style={{ fontSize: '0.78rem', color: '#475569' }}>{payerEmail}</div>
                    </td>

                    <td style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
                      {payerPhone}
                    </td>

                    <td style={{ fontSize: '0.78rem', minWidth: '220px' }}>
                      {ord.hardcopyCount > 0 && addresses.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                          {addresses.map((a, i) => (
                            <div key={i} style={{ padding: '0.35rem 0.5rem', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                              <strong>Book #{i + 1}:</strong> {a.recipientName}, {a.addressLine}, {a.city}, {a.state} {a.postalCode}, {a.country} ({a.phoneCode} {a.phone})
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>Digital APC Only</span>
                      )}
                    </td>

                    <td style={{ fontWeight: 800, textAlign: 'center' }}>
                      {ord.hardcopyCount || 0}
                    </td>

                    <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                      <div style={{ fontWeight: 800, fontSize: '0.95rem', color: '#059669' }}>
                        ₹{ord.totalAmount}
                      </div>
                      {ord.includeApc && <div>APC: ₹{ord.apcAmount}</div>}
                      {ord.hardcopyCount > 0 && <div>Books: ₹{ord.hardcopyAmount}</div>}
                      {ord.postageAmount > 0 && <div>Postage: ₹{ord.postageAmount}</div>}
                    </td>

                    <td style={{ fontSize: '0.74rem', fontFamily: 'monospace' }}>
                      <div>
                        <strong>Pay:</strong> {ord.razorpayPaymentId || '—'}
                      </div>
                      <div style={{ color: '#64748b' }}>
                        <strong>Ord:</strong> {ord.razorpayOrderId || '—'}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
