'use client';

import { useState, useMemo, useEffect } from 'react';
import Modal from './Modal';
import { calculatePaperOrderPricing, PORTAL_PRICING } from '@/lib/portal/pricing';
import { COUNTRY_DIAL_CODES, ELIGIBLE_NATIONALITIES } from '@/lib/portal/countries';

const COUNTRY_CODE_LABELS = COUNTRY_DIAL_CODES.map((c) => `${c.name} (${c.code})`);

function SearchableField({ value, options, placeholder, onChange }) {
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
        onBlur={() => setTimeout(() => setOpen(false), 160)}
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
            maxHeight: '185px',
            overflowY: 'auto',
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: '10px',
            boxShadow: '0 14px 30px rgba(15, 23, 42, 0.16)',
            zIndex: 60,
          }}
        >
          {filtered.length === 0 ? (
            <div style={{ padding: '0.55rem 0.8rem', fontSize: '0.82rem', color: '#94a3b8' }}>
              No match found.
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
                  padding: '0.52rem 0.85rem',
                  border: 'none',
                  background: opt === value ? '#eef2ff' : 'transparent',
                  color: '#0f172a',
                  fontSize: '0.84rem',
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

function loadRazorpayScript() {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function makeDefaultAddress(author = {}) {
  const country =
    !author.nationality || author.nationality.toLowerCase() === 'indian'
      ? 'India'
      : author.nationality;
  const isIndia = country.toLowerCase() === 'india';
  return {
    recipientName: author.name || '',
    country,
    addressLine: '',
    city: '',
    state: '',
    postalCode: '',
    phoneCountry: isIndia ? 'India (+91)' : author.phoneCountry || 'India (+91)',
    phoneCode: isIndia ? '+91' : author.phoneCode || '+91',
    phone: author.phone || '',
  };
}

export default function PayJournalModal({ isOpen, onClose, paper, onPaymentSuccess }) {
  const authors = paper?.authors?.length > 0 ? paper.authors : [{ name: 'Main Author', nationality: 'India' }];
  const mainAuthor = authors[0] || {};
  const totalAuthors = authors.length;
  const alreadyOrderedBooks = Math.max(0, Number(paper?.hardcopyOrderedCount) || 0);
  const remainingBookAllowance = Math.max(0, totalAuthors - alreadyOrderedBooks);

  const [step, setStep] = useState(1); // 1 = APC, 2 = Books, 3 = Final Math & Pay
  const [includeApc, setIncludeApc] = useState(true);
  const [hardcopyCount, setHardcopyCount] = useState(0);
  const [sameAddress, setSameAddress] = useState(false);
  const [shippingList, setShippingList] = useState(() => [makeDefaultAddress(mainAuthor)]);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');

  const isBookOptionActive = Boolean(paper?.apcPaid || includeApc);

  useEffect(() => {
    if (isOpen) {
      setStep(1);
      setIncludeApc(!paper?.apcPaid);
      setHardcopyCount(0);
      setSameAddress(false);
      setShippingList([makeDefaultAddress(paper?.authors?.[0] || {})]);
      setError('');
      setProcessing(false);
    }
  }, [isOpen, paper]);

  useEffect(() => {
    if (!isBookOptionActive && hardcopyCount > 0) {
      setHardcopyCount(0);
    }
  }, [isBookOptionActive, hardcopyCount]);

  useEffect(() => {
    if (hardcopyCount <= 0) return;
    setShippingList((prev) => {
      const next = [...prev];
      while (next.length < hardcopyCount) {
        const coAuthor = paper?.authors?.[next.length] || {};
        next.push(
          sameAddress
            ? { ...next[0] }
            : makeDefaultAddress(coAuthor.name ? coAuthor : {})
        );
      }
      return next.slice(0, hardcopyCount);
    });
  }, [hardcopyCount, sameAddress, paper]);

  const updateBookField = (bookIdx, field, value) => {
    setShippingList((prev) => {
      const baseItem = { ...(prev[bookIdx] || makeDefaultAddress(mainAuthor)) };

      if (field === 'country') {
        const isIndia = value.toLowerCase() === 'india';
        const dialMatch = COUNTRY_DIAL_CODES.find(
          (c) => c.name.toLowerCase() === value.toLowerCase()
        );
        baseItem.country = value;
        if (isIndia) {
          baseItem.phoneCountry = 'India (+91)';
          baseItem.phoneCode = '+91';
          baseItem.phone = baseItem.phone.slice(0, 10);
        } else if (dialMatch) {
          baseItem.phoneCountry = `${dialMatch.name} (${dialMatch.code})`;
          baseItem.phoneCode = dialMatch.code;
        }
      } else if (field === 'phoneCountry') {
        const match = COUNTRY_DIAL_CODES.find((c) => `${c.name} (${c.code})` === value);
        baseItem.phoneCountry = value;
        if (match) baseItem.phoneCode = match.code;
      } else if (field === 'phone') {
        const isIndia = baseItem.country.toLowerCase() === 'india' || baseItem.phoneCode === '+91';
        baseItem.phone = value.replace(/\D/g, '').slice(0, isIndia ? 10 : 15);
      } else {
        baseItem[field] = value;
      }

      if (sameAddress && bookIdx === 0) {
        return prev.map(() => ({ ...baseItem }));
      }
      return prev.map((item, idx) => (idx === bookIdx ? baseItem : item));
    });
  };

  const handleSameAddressReplicate = () => {
    setSameAddress(true);
    setShippingList((prev) => {
      const first = prev[0] || makeDefaultAddress(mainAuthor);
      return Array.from({ length: Math.max(1, hardcopyCount) }, () => ({ ...first }));
    });
  };

  const breakdown = useMemo(
    () =>
      calculatePaperOrderPricing({
        paper,
        includeApc: paper?.apcPaid ? false : includeApc,
        hardcopyCount: isBookOptionActive ? hardcopyCount : 0,
        shippingAddresses: shippingList,
        sameAddress,
      }),
    [paper, includeApc, isBookOptionActive, hardcopyCount, shippingList, sameAddress]
  );

  const tierRates = PORTAL_PRICING[breakdown.nationalityTier];

  const validateStep2 = () => {
    if (hardcopyCount > 0) {
      for (let i = 0; i < hardcopyCount; i++) {
        const addr = sameAddress ? shippingList[0] : shippingList[i];
        if (
          !addr?.recipientName?.trim() ||
          !addr?.country?.trim() ||
          !addr?.addressLine?.trim() ||
          !addr?.city?.trim() ||
          !addr?.state?.trim() ||
          !addr?.postalCode?.trim() ||
          !addr?.phone?.trim()
        ) {
          setError(`Please complete all delivery details for Book #${i + 1}.`);
          return false;
        }
      }
    }
    return true;
  };

  const handleNext = () => {
    setError('');
    if (step === 1) {
      if (!paper?.apcPaid && !includeApc) {
        setError('Digital APC must be selected to continue.');
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!validateStep2()) return;
      if (paper?.apcPaid && hardcopyCount === 0) {
        setError('Digital APC is already paid. Please select at least 1 hardcopy book to proceed.');
        return;
      }
      setStep(3);
    }
  };

  const handleCheckout = async () => {
    setError('');
    if (!validateStep2()) return;

    if (breakdown.totalAmount <= 0) {
      setError('Nothing payable selected.');
      return;
    }

    setProcessing(true);
    try {
      const sdkLoaded = await loadRazorpayScript();
      if (!sdkLoaded || !window.Razorpay) {
        setError('Could not load Razorpay Checkout. Please check your internet connection.');
        setProcessing(false);
        return;
      }

      const orderRes = await fetch('/api/portal/payments/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paperId: paper._id,
          includeApc: breakdown.shouldChargeApc,
          hardcopyCount,
          sameAddress,
          shippingAddresses: hardcopyCount > 0 ? shippingList.slice(0, hardcopyCount) : [],
        }),
      });
      const orderData = await orderRes.json();
      if (!orderRes.ok) {
        setError(orderData.error || 'Failed to initialize payment order.');
        setProcessing(false);
        return;
      }

      const rzp = new window.Razorpay({
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency,
        name: 'WISDOM Journal',
        description: `${paper.paperId} — ${breakdown.shouldChargeApc ? 'APC' : ''}${breakdown.shouldChargeApc && hardcopyCount > 0 ? ' + ' : ''}${hardcopyCount > 0 ? `${hardcopyCount} Hardcopy` : ''}`,
        order_id: orderData.orderId,
        prefill: {
          name: mainAuthor.name || '',
          email: mainAuthor.email || '',
          contact: `${mainAuthor.phoneCode || ''}${mainAuthor.phone || ''}`.replace(/[^\d+]/g, ''),
        },
        theme: { color: '#4f46e5' },
        handler: async (response) => {
          try {
            const verifyRes = await fetch('/api/portal/payments/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(response),
            });
            const verifyData = await verifyRes.json();
            if (!verifyRes.ok) {
              setError(verifyData.error || 'Payment verification failed.');
            } else {
              onPaymentSuccess?.(verifyData);
              onClose();
            }
          } catch {
            setError('Error verifying payment. Please contact support with your Payment ID.');
          } finally {
            setProcessing(false);
          }
        },
        modal: {
          ondismiss: () => setProcessing(false),
        },
      });

      rzp.on('payment.failed', (resp) => {
        setError(resp?.error?.description || 'Payment failed. Please try again.');
        setProcessing(false);
      });

      rzp.open();
    } catch (err) {
      setError(err?.message || 'Network error starting checkout.');
      setProcessing(false);
    }
  };

  const stepsMeta = [
    { num: 1, label: 'Digital APC' },
    { num: 2, label: 'Hardcopy Books' },
    { num: 3, label: 'Final Summary' },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={`Publication Checkout — ${paper?.paperId || ''}`}
    >
      <style>{`
        @keyframes wisdomStepFade {
          from { opacity: 0; transform: translateX(10px); }
          to { opacity: 1; transform: translateX(0); }
        }
        .wisdom-step-pane {
          animation: wisdomStepFade 0.24s cubic-bezier(0.22, 1, 0.36, 1);
        }
      `}</style>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        {/* Google-style Stepper Header */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '0.5rem',
            padding: '0.5rem',
            borderRadius: '12px',
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
          }}
        >
          {stepsMeta.map((s) => {
            const isActive = step === s.num;
            const isDone = step > s.num;
            return (
              <div
                key={s.num}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.45rem',
                  padding: '0.55rem 0.65rem',
                  borderRadius: '8px',
                  background: isActive ? '#ffffff' : 'transparent',
                  boxShadow: isActive ? '0 2px 8px rgba(15, 23, 42, 0.06)' : 'none',
                  color: isActive ? '#4f46e5' : isDone ? '#059669' : '#64748b',
                  fontSize: '0.82rem',
                  fontWeight: isActive || isDone ? 700 : 500,
                  transition: 'all 0.2s ease',
                }}
              >
                <span
                  style={{
                    width: '20px',
                    height: '20px',
                    borderRadius: '50%',
                    background: isActive ? '#4f46e5' : isDone ? '#059669' : '#e2e8f0',
                    color: isActive || isDone ? '#ffffff' : '#475569',
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {isDone ? '✓' : s.num}
                </span>
                <span>{s.label}</span>
              </div>
            );
          })}
        </div>

        {error && (
          <div className="portal-alert error">
            <span>{error}</span>
          </div>
        )}

        {/* PAGE 1: DIGITAL APC BREAKDOWN */}
        {step === 1 && (
          <div key="step-1" className="wisdom-step-pane" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div
              style={{
                padding: '0.9rem 1.1rem',
                borderRadius: '12px',
                background: 'linear-gradient(135deg, #eef2ff 0%, #f5f3ff 100%)',
                border: '1px solid #c7d2fe',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.5rem',
              }}
            >
              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#4f46e5' }}>
                  Step 1 • Digital Processing Fee (APC)
                </div>
                <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#1e1b4b', marginTop: '0.15rem' }}>
                  {breakdown.nationalityTier} Tier (First Author: {mainAuthor.nationality || 'India'})
                </div>
              </div>
              <span
                style={{
                  padding: '0.25rem 0.7rem',
                  borderRadius: '999px',
                  background: paper?.apcPaid ? '#dcfce7' : '#ffffff',
                  color: paper?.apcPaid ? '#166534' : '#4338ca',
                  border: '1px solid #c7d2fe',
                  fontSize: '0.76rem',
                  fontWeight: 800,
                }}
              >
                {paper?.apcPaid ? 'APC ALREADY PAID' : `${totalAuthors} ${totalAuthors === 1 ? 'Author' : 'Authors'}`}
              </span>
            </div>

            {paper?.apcPaid ? (
              <div className="portal-alert success">
                <span>
                  Your Digital APC has already been paid! Click <strong>Next</strong> to order printed journal hardcopies.
                </span>
              </div>
            ) : (
              <div
                style={{
                  padding: '1.15rem 1.25rem',
                  borderRadius: '14px',
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.75rem',
                }}
              >
                <div style={{ fontSize: '0.8rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#64748b' }}>
                  Author-Wise APC Breakdown
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {authors.map((author, idx) => {
                    const fee = idx === 0 ? tierRates.apcBase : tierRates.apcCo;
                    return (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '0.65rem 0.9rem',
                          borderRadius: '10px',
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          fontSize: '0.88rem',
                        }}
                      >
                        <div>
                          <span style={{ fontWeight: 700, color: '#0f172a' }}>{author.name || `Author ${idx + 1}`}</span>{' '}
                          <span style={{ fontSize: '0.76rem', color: '#64748b' }}>
                            ({idx === 0 ? '1st Author' : `Co-Author #${idx}`})
                          </span>
                        </div>
                        <span style={{ fontWeight: 800, color: '#0f172a' }}>
                          APC = ₹{fee}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingTop: '0.85rem',
                    marginTop: '0.25rem',
                    borderTop: '2px dashed #cbd5e1',
                    fontSize: '1.08rem',
                    fontWeight: 900,
                    color: '#4f46e5',
                  }}
                >
                  <span>TOTAL APC</span>
                  <span>₹{breakdown.apcAmount}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* PAGE 2: HARDCOPY JOURNAL BOOKS & SHIPPING */}
        {step === 2 && (
          <div key="step-2" className="wisdom-step-pane" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div
              style={{
                padding: '1.1rem 1.2rem',
                borderRadius: '14px',
                border: '1px solid #e2e8f0',
                background: '#ffffff',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '1rem',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontWeight: 800, fontSize: '0.96rem', color: '#0f172a' }}>
                  Do you need printed journal hardcopies?
                </div>
                <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '0.2rem' }}>
                  {remainingBookAllowance === 0
                    ? `All ${totalAuthors} allowed books have already been ordered.`
                    : alreadyOrderedBooks > 0
                      ? `Already ordered ${alreadyOrderedBooks} of ${totalAuthors}. You can order up to ${remainingBookAllowance} more (₹${tierRates.bookCo} each).`
                      : `You can select between 0 and ${remainingBookAllowance} ${remainingBookAllowance === 1 ? 'book' : 'books'} (₹${tierRates.bookBase} 1st book${remainingBookAllowance > 1 ? `, +₹${tierRates.bookCo} each extra` : ''}).`}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', background: '#f1f5f9', padding: '0.35rem 0.55rem', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <button
                  type="button"
                  disabled={hardcopyCount <= 0}
                  onClick={() => setHardcopyCount((c) => Math.max(0, c - 1))}
                  className="portal-btn portal-btn-outline portal-btn-sm"
                  style={{ width: '32px', height: '32px', padding: 0, background: '#ffffff' }}
                >
                  -
                </button>
                <span style={{ fontWeight: 800, fontSize: '1.05rem', minWidth: '24px', textAlign: 'center', color: '#0f172a' }}>
                  {hardcopyCount}
                </span>
                <button
                  type="button"
                  disabled={hardcopyCount >= remainingBookAllowance}
                  onClick={() => setHardcopyCount((c) => Math.min(remainingBookAllowance, c + 1))}
                  className="portal-btn portal-btn-outline portal-btn-sm"
                  style={{ width: '32px', height: '32px', padding: 0, background: '#ffffff' }}
                >
                  +
                </button>
              </div>
            </div>

            {remainingBookAllowance > 0 && hardcopyCount === remainingBookAllowance && (
              <div className="portal-alert warning" style={{ fontSize: '0.82rem' }}>
                <span>
                  To get more than <strong>{totalAuthors}</strong> total {totalAuthors === 1 ? 'book' : 'books'}, please pay only the APC and contact us at{' '}
                  <a href="mailto:editorial@wisdomj.in" style={{ fontWeight: 700, textDecoration: 'underline' }}>
                    editorial@wisdomj.in
                  </a>{' '}
                  with your payment details.
                </span>
              </div>
            )}

            {hardcopyCount > 0 && (
              <>
                {/* Book-wise price breakdown */}
                <div
                  style={{
                    padding: '1rem 1.15rem',
                    borderRadius: '12px',
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.45rem',
                  }}
                >
                  <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', color: '#64748b' }}>
                    Hardcopy Price Breakdown
                  </div>
                  {Array.from({ length: hardcopyCount }).map((_, i) => {
                    const price = alreadyOrderedBooks > 0 || i > 0 ? tierRates.bookCo : tierRates.bookBase;
                    return (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', color: '#0f172a' }}>
                        <span>Book #{alreadyOrderedBooks + i + 1}</span>
                        <span style={{ fontWeight: 700 }}>₹{price}</span>
                      </div>
                    );
                  })}
                  <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '0.45rem', borderTop: '1px solid #cbd5e1', fontWeight: 800, fontSize: '0.92rem', color: '#4f46e5' }}>
                    <span>Total Books ({hardcopyCount})</span>
                    <span>₹{breakdown.hardcopyAmount}</span>
                  </div>
                </div>

                {hardcopyCount >= 2 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', padding: '0.75rem 1rem', borderRadius: '10px', background: '#eef2ff', border: '1px solid #c7d2fe' }}>
                    <span style={{ fontSize: '0.8rem', color: '#312e81', fontWeight: 600 }}>
                      {sameAddress ? 'Book 1 address replicated to all books.' : 'Deliver all books to the same address?'}
                    </span>
                    <div style={{ display: 'flex', gap: '0.45rem' }}>
                      <button
                        type="button"
                        onClick={handleSameAddressReplicate}
                        className="portal-btn portal-btn-outline portal-btn-sm"
                        style={{
                          background: sameAddress ? '#4f46e5' : '#ffffff',
                          borderColor: '#4f46e5',
                          color: sameAddress ? '#ffffff' : '#4f46e5',
                          fontWeight: 700,
                        }}
                      >
                        {hardcopyCount === 2
                          ? 'Both books to be delivered at the same address'
                          : 'All books to be delivered at the same address'}
                      </button>
                      {sameAddress && (
                        <button
                          type="button"
                          onClick={() => setSameAddress(false)}
                          className="portal-btn portal-btn-ghost portal-btn-sm"
                        >
                          Edit separately
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {shippingList.slice(0, hardcopyCount).map((addr, bookIdx) => {
                  const isIndiaDelivery = addr.country.trim().toLowerCase() === 'india';
                  const isReplicatedReadOnly = sameAddress && bookIdx > 0;
                  return (
                    <div
                      key={bookIdx}
                      style={{
                        padding: '1.05rem 1.15rem',
                        borderRadius: '12px',
                        border: '1px solid #cbd5e1',
                        background: isReplicatedReadOnly ? '#f8fafc' : '#ffffff',
                        opacity: isReplicatedReadOnly ? 0.82 : 1,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.75rem',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <span style={{ fontWeight: 800, fontSize: '0.92rem', color: '#0f172a' }}>
                          Book {bookIdx + 1} Delivery Details
                        </span>
                        <span
                          style={{
                            fontSize: '0.73rem',
                            fontWeight: 700,
                            padding: '0.18rem 0.6rem',
                            borderRadius: '999px',
                            background: isIndiaDelivery ? '#dcfce7' : '#fef3c7',
                            color: isIndiaDelivery ? '#166534' : '#92400e',
                          }}
                        >
                          {isReplicatedReadOnly
                            ? 'Same as Book 1'
                            : isIndiaDelivery
                              ? 'India • Free Postage'
                              : 'Outside India • +₹1000 Postage'}
                        </span>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(205px, 1fr))', gap: '0.7rem' }}>
                        <div>
                          <label className="portal-label">Recipient Full Name *</label>
                          <input
                            type="text"
                            className="portal-input"
                            disabled={isReplicatedReadOnly}
                            value={addr.recipientName}
                            onChange={(e) => updateBookField(bookIdx, 'recipientName', e.target.value)}
                            required
                          />
                        </div>

                        <div>
                          <label className="portal-label">Delivery Country *</label>
                          {isReplicatedReadOnly ? (
                            <input type="text" className="portal-input" disabled value={addr.country} />
                          ) : (
                            <SearchableField
                              value={addr.country}
                              options={ELIGIBLE_NATIONALITIES}
                              placeholder="Search delivery country..."
                              onChange={(val) => updateBookField(bookIdx, 'country', val)}
                            />
                          )}
                        </div>

                        <div style={{ gridColumn: '1 / -1' }}>
                          <label className="portal-label">Full Street Address *</label>
                          <input
                            type="text"
                            className="portal-input"
                            disabled={isReplicatedReadOnly}
                            placeholder="House/Flat No., Street, Landmark"
                            value={addr.addressLine}
                            onChange={(e) => updateBookField(bookIdx, 'addressLine', e.target.value)}
                            required
                          />
                        </div>

                        <div>
                          <label className="portal-label">City *</label>
                          <input
                            type="text"
                            className="portal-input"
                            disabled={isReplicatedReadOnly}
                            value={addr.city}
                            onChange={(e) => updateBookField(bookIdx, 'city', e.target.value)}
                            required
                          />
                        </div>

                        <div>
                          <label className="portal-label">State / Province *</label>
                          <input
                            type="text"
                            className="portal-input"
                            disabled={isReplicatedReadOnly}
                            value={addr.state}
                            onChange={(e) => updateBookField(bookIdx, 'state', e.target.value)}
                            required
                          />
                        </div>

                        <div>
                          <label className="portal-label">Postal / PIN Code *</label>
                          <input
                            type="text"
                            className="portal-input"
                            disabled={isReplicatedReadOnly}
                            value={addr.postalCode}
                            onChange={(e) => updateBookField(bookIdx, 'postalCode', e.target.value)}
                            required
                          />
                        </div>

                        {!isIndiaDelivery && (
                          <div>
                            <label className="portal-label">Country (with Code) *</label>
                            {isReplicatedReadOnly ? (
                              <input type="text" className="portal-input" disabled value={addr.phoneCountry} />
                            ) : (
                              <SearchableField
                                value={addr.phoneCountry}
                                options={COUNTRY_CODE_LABELS}
                                placeholder="Search country or code..."
                                onChange={(val) => updateBookField(bookIdx, 'phoneCountry', val)}
                              />
                            )}
                          </div>
                        )}

                        <div style={{ gridColumn: isIndiaDelivery ? 'auto' : '1 / -1' }}>
                          <label className="portal-label">
                            Delivery Contact Mobile ({isIndiaDelivery ? '+91' : addr.phoneCode}) *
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
                              {isIndiaDelivery ? '+91' : addr.phoneCode || '+1'}
                            </span>
                            <input
                              type="tel"
                              inputMode="numeric"
                              maxLength={isIndiaDelivery ? 10 : 15}
                              className="portal-input"
                              style={{ borderRadius: '0 10px 10px 0', flex: 1 }}
                              disabled={isReplicatedReadOnly}
                              placeholder={isIndiaDelivery ? '10-digit mobile' : 'Mobile number'}
                              value={addr.phone}
                              onChange={(e) => updateBookField(bookIdx, 'phone', e.target.value)}
                              required
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}

        {/* PAGE 3: FINAL MATH & RAZORPAY CHECKOUT */}
        {step === 3 && (
          <div key="step-3" className="wisdom-step-pane" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div
              style={{
                padding: '1.25rem',
                borderRadius: '14px',
                background: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 100%)',
                color: '#f8fafc',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.65rem',
              }}
            >
              <div style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#a5b4fc' }}>
                Final Itemized Summary
              </div>

              {!paper?.apcPaid ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', paddingBottom: '0.55rem', borderBottom: '1px solid rgba(255,255,255,0.12)', fontSize: '0.85rem' }}>
                  {authors.map((a, idx) => (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', color: '#cbd5e1' }}>
                      <span>{a.name || `Author ${idx + 1}`} — APC</span>
                      <span>₹{idx === 0 ? tierRates.apcBase : tierRates.apcCo}</span>
                    </div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, color: '#ffffff', marginTop: '0.2rem' }}>
                    <span>Total APC</span>
                    <span>₹{breakdown.apcAmount}</span>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', color: '#6ee7b7', paddingBottom: '0.5rem', borderBottom: '1px solid rgba(255,255,255,0.12)' }}>
                  <span>Digital APC</span>
                  <span>Already Paid (₹0)</span>
                </div>
              )}

              {hardcopyCount > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', paddingBottom: '0.55rem', borderBottom: '1px solid rgba(255,255,255,0.12)', fontSize: '0.85rem' }}>
                  {Array.from({ length: hardcopyCount }).map((_, i) => {
                    const price = alreadyOrderedBooks > 0 || i > 0 ? tierRates.bookCo : tierRates.bookBase;
                    return (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', color: '#cbd5e1' }}>
                        <span>Printed Book #{alreadyOrderedBooks + i + 1}</span>
                        <span>₹{price}</span>
                      </div>
                    );
                  })}
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#cbd5e1' }}>
                    <span>
                      Postage &amp; Handling
                      {breakdown.internationalBooksCount > 0
                        ? ` (${breakdown.internationalBooksCount} × ₹1000)`
                        : ''}
                    </span>
                    <span>{breakdown.postageAmount > 0 ? `₹${breakdown.postageAmount}` : 'Free (₹0)'}</span>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '1.25rem', fontWeight: 900, paddingTop: '0.2rem' }}>
                <span>GRAND TOTAL</span>
                <span style={{ color: '#a5b4fc' }}>₹{breakdown.totalAmount}</span>
              </div>
            </div>

            {hardcopyCount > 0 && (
              <div style={{ padding: '0.9rem 1rem', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.82rem', color: '#475569', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                <strong style={{ color: '#0f172a' }}>Delivery Summary:</strong>
                {shippingList.slice(0, hardcopyCount).map((addr, i) => (
                  <div key={i}>
                    <strong>Book #{i + 1}:</strong> {addr.recipientName}, {addr.addressLine}, {addr.city}, {addr.state} {addr.postalCode}, {addr.country} ({addr.phoneCode} {addr.phone})
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Footer Navigation Buttons */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', paddingTop: '0.5rem', borderTop: '1px solid #e2e8f0' }}>
          <button
            type="button"
            className="portal-btn portal-btn-outline"
            onClick={() => {
              setError('');
              if (step === 1) onClose();
              else setStep((s) => s - 1);
            }}
          >
            {step === 1 ? 'Cancel' : '← Back'}
          </button>

          {step < 3 ? (
            <button
              type="button"
              className="portal-btn portal-btn-primary"
              onClick={handleNext}
              style={{ paddingLeft: '1.5rem', paddingRight: '1.5rem', fontWeight: 700 }}
            >
              Next →
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCheckout}
              className="portal-btn portal-btn-primary"
              disabled={processing || breakdown.totalAmount <= 0}
              style={{ paddingLeft: '1.5rem', paddingRight: '1.5rem', fontWeight: 800, background: '#059669' }}
            >
              {processing ? 'Opening Razorpay...' : `Pay ₹${breakdown.totalAmount} with Razorpay`}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
