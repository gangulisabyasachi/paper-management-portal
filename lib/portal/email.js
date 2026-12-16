const RESEND_API_URL = 'https://api.resend.com/emails';

function getEmailConfig() {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM || 'WISDOM Journal <no-reply@wisdomj.in>';
  return { apiKey, from };
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getPortalUrl() {
  if (process.env.NEXT_PUBLIC_PORTAL_URL) {
    return process.env.NEXT_PUBLIC_PORTAL_URL.replace(/\/+$/, '');
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return 'https://pmt.wisdomj.in';
}

function ctaButtonHtml(href, label) {
  return `
    <div style="margin:22px 0 6px;">
      <a href="${escapeHtml(href)}" style="display:inline-block; padding:12px 24px; background:#4f46e5; color:#ffffff; text-decoration:none; font-weight:700; font-size:14px; border-radius:10px;">
        ${escapeHtml(label)} →
      </a>
    </div>
  `;
}

function wrapEmailLayout({ title, subtitle, bodyHtml }) {
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#f4f6fb; padding:32px 16px; color:#0f172a;">
      <div style="max-width:560px; margin:0 auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:14px; overflow:hidden; box-shadow:0 10px 25px -5px rgba(15,23,42,0.06);">
        <div style="background:linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding:24px 28px; color:#ffffff;">
          <div style="font-size:12px; font-weight:700; letter-spacing:2px; text-transform:uppercase; opacity:0.9;">WISDOM Journal Portal</div>
          <h1 style="margin:6px 0 0; font-size:20px; font-weight:700; line-height:1.3;">${escapeHtml(title)}</h1>
          ${subtitle ? `<p style="margin:6px 0 0; font-size:13px; opacity:0.9;">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <div style="padding:26px 28px; font-size:14px; line-height:1.65; color:#334155;">
          ${bodyHtml}
        </div>
        <div style="padding:16px 28px; background:#f8fafc; border-top:1px solid #e2e8f0; font-size:12px; color:#64748b; line-height:1.6;">
          <div>
            For any queries, contact us at <a href="mailto:editorial@wisdomj.in" style="color:#4f46e5; text-decoration:none; font-weight:600;">editorial@wisdomj.in</a> or call <a href="tel:+918910010980" style="color:#4f46e5; text-decoration:none; font-weight:600;">+91 89100 10980</a>.
          </div>
          <div style="margin-top:4px; color:#94a3b8;">
            <strong>This mailbox is not monitored.</strong> Please do not reply to this address. (WISDOM Journal • <a href="https://wisdomj.in" style="color:#4f46e5; text-decoration:none;">wisdomj.in</a>)
          </div>
        </div>
      </div>
    </div>
  `;
}

export async function sendResendEmail({ to, subject, html, text }) {
  const { apiKey, from } = getEmailConfig();
  if (!apiKey) {
    throw new Error('RESEND_API_KEY is not configured.');
  }

  const recipients = Array.isArray(to) ? to.filter(Boolean) : [to].filter(Boolean);
  if (recipients.length === 0) return null;

  const payload = { from, to: recipients, subject };
  if (html) payload.html = html;
  if (text) payload.text = text;

  const res = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.error || `Resend failed (${res.status})`);
  }
  return data;
}

export async function sendOtpEmail({ to, name, otp, purpose = 'signup' }) {
  const isReset = purpose === 'password_reset';
  const subject = isReset
    ? 'WISDOM Portal — Password Reset Verification Code'
    : 'WISDOM Portal — Verify Your Email Address';

  const html = wrapEmailLayout({
    title: isReset ? 'Password Reset Request' : 'Verify Your Email',
    subtitle: 'One-Time Verification Code (Valid for 10 minutes)',
    bodyHtml: `
      <p>Hello ${escapeHtml(name || 'Author')},</p>
      <p>${
        isReset
          ? 'We received a request to reset your WISDOM Paper Management Portal password. Use the verification code below to proceed:'
          : 'Thank you for registering on the WISDOM Paper Management Portal. Enter the verification code below to activate your account:'
      }</p>
      <div style="margin:22px 0; text-align:center;">
        <div style="display:inline-block; padding:14px 28px; border-radius:12px; background:#eef2ff; border:1px solid #c7d2fe; font-size:28px; font-weight:800; letter-spacing:8px; color:#4f46e5; font-family:monospace;">
          ${escapeHtml(otp)}
        </div>
      </div>
      <p style="font-size:13px; color:#64748b;">This code expires in <strong>10 minutes</strong>. If you did not request this, you can safely ignore this email.</p>
    `,
  });

  return sendResendEmail({ to, subject, html });
}

export async function sendSubmissionConfirmationEmail({
  to,
  name,
  paperId,
  title,
  issueLabel,
}) {
  const subject = `Submission Confirmed — ${paperId} | WISDOM Journal`;
  const html = wrapEmailLayout({
    title: 'Manuscript Submission Confirmed',
    subtitle: `Reference ID: ${paperId}`,
    bodyHtml: `
      <p>Dear ${escapeHtml(name || 'Author')},</p>
      <p>Your manuscript has been successfully submitted to the <strong>WISDOM Paper Management Portal</strong> and has passed initial AI &amp; plagiarism screening.</p>
      <div style="margin:18px 0; padding:16px; border-radius:10px; background:#f8fafc; border:1px solid #e2e8f0;">
        <div style="margin-bottom:8px;"><strong>Paper ID:</strong> <span style="color:#4f46e5; font-weight:700;">${escapeHtml(paperId)}</span></div>
        <div style="margin-bottom:8px;"><strong>Title:</strong> ${escapeHtml(title)}</div>
        <div><strong>Target Issue:</strong> ${escapeHtml(issueLabel || 'Current Open Issue')}</div>
      </div>
      <p>You can track peer review progress and editorial updates anytime from your Author Dashboard.</p>
      ${ctaButtonHtml(`${getPortalUrl()}/portal/dashboard`, 'Open Author Dashboard')}
    `,
  });

  return sendResendEmail({ to, subject, html });
}

export async function sendDecisionEmail({
  to,
  name,
  paperId,
  title,
  decision,
  decisionLetter,
  revisionType,
  revisionDeadline,
  finalScore,
}) {
  const revisionLabel =
    revisionType === 'minor'
      ? 'Minor Revisions Requested'
      : revisionType === 'major'
        ? 'Major Revisions Requested'
        : 'Revisions Requested';

  const labelMap = {
    accepted: 'Accepted for Publication',
    rejected: 'Manuscript Rejected',
    revisions_requested: revisionLabel,
  };
  const colorMap = {
    accepted: '#059669',
    rejected: '#dc2626',
    revisions_requested: '#d97706',
  };

  const decisionLabel = labelMap[decision] || decision;
  const badgeColor = colorMap[decision] || '#4f46e5';
  const subject = `Editorial Decision (${decisionLabel}) — ${paperId} | WISDOM Journal`;
  const deadlineStr = revisionDeadline
    ? new Date(revisionDeadline).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : null;

  const html = wrapEmailLayout({
    title: 'Editorial Decision Notice',
    subtitle: `${paperId} • ${decisionLabel}`,
    bodyHtml: `
      <p>Dear ${escapeHtml(name || 'Author')},</p>
      <p>The Editorial Board has recorded a decision on your manuscript:</p>
      <div style="margin:18px 0; padding:16px; border-radius:10px; background:#f8fafc; border:1px solid #e2e8f0;">
        <div style="margin-bottom:8px;"><strong>Paper ID:</strong> ${escapeHtml(paperId)}</div>
        <div style="margin-bottom:8px;"><strong>Title:</strong> ${escapeHtml(title)}</div>
        ${
          typeof finalScore === 'number'
            ? `<div style="margin-bottom:8px;"><strong>Final Review Score:</strong> ${finalScore} / 100</div>`
            : ''
        }
        <div><strong>Decision:</strong> <span style="color:${badgeColor}; font-weight:700;">${escapeHtml(decisionLabel)}</span></div>
        ${
          decision === 'revisions_requested' && deadlineStr
            ? `<div style="margin-top:8px;"><strong>Revision Upload Deadline:</strong> ${escapeHtml(deadlineStr)} (7 days)</div>`
            : ''
        }
      </div>
      ${
        decisionLetter
          ? `<div style="margin:18px 0; padding:14px 16px; border-left:4px solid ${badgeColor}; background:#ffffff; border-top:1px solid #e2e8f0; border-right:1px solid #e2e8f0; border-bottom:1px solid #e2e8f0;">
              <div style="font-size:12px; font-weight:700; text-transform:uppercase; color:#64748b; margin-bottom:6px;">Editorial Remarks</div>
              <div style="white-space:pre-line;">${escapeHtml(decisionLetter)}</div>
            </div>`
          : ''
      }
      ${
        decision === 'accepted'
          ? `<div style="margin:18px 0; padding:14px 16px; border-radius:10px; background:#ecfdf5; border:1px solid #a7f3d0; color:#065f46; font-weight:700;">
              Paper is approved subject to payment of APC. For more details, login to your dashboard.
            </div>`
          : ''
      }
      <p>Please sign in to the WISDOM Paper Management Portal to view full reviewer feedback${decision === 'revisions_requested' ? ' and upload your revised manuscript (subject to AI & plagiarism screening)' : ''}.</p>
      ${ctaButtonHtml(`${getPortalUrl()}/portal/dashboard`, 'Open Author Dashboard')}
    `,
  });

  return sendResendEmail({ to, subject, html });
}

export async function sendApcReminderEmail({
  to,
  name,
  paperId,
  title,
  remainingDays,
  expired = false,
}) {
  const subject = expired
    ? `REJECTED DUE TO NON-PAYMENT OF APC — ${paperId} | WISDOM Journal`
    : `APC Payment Reminder (${remainingDays} ${remainingDays === 1 ? 'Day' : 'Days'} Left) — ${paperId} | WISDOM Journal`;

  const html = wrapEmailLayout({
    title: expired ? 'Paper Rejected — Non-Payment of APC' : 'APC Payment Reminder',
    subtitle: expired
      ? `${paperId} • 7-Day Window Elapsed`
      : `${paperId} • ${remainingDays} ${remainingDays === 1 ? 'Day' : 'Days'} Remaining`,
    bodyHtml: `
      <p>Dear ${escapeHtml(name || 'Author')},</p>
      ${
        expired
          ? `<div style="margin:18px 0; padding:16px; border-radius:10px; background:#fef2f2; border:1px solid #fecaca; color:#991b1b; font-weight:800;">
               REJECTED DUE TO NON-PAYMENT OF APC. CONTACT EDITOR FOR FURTHER DETAILS.
             </div>
             <div style="margin:18px 0; padding:16px; border-radius:10px; background:#f8fafc; border:1px solid #e2e8f0;">
               <div style="margin-bottom:8px;"><strong>Paper ID:</strong> ${escapeHtml(paperId)}</div>
               <div><strong>Title:</strong> ${escapeHtml(title)}</div>
             </div>
             <p>The 7-day window to complete the Article Processing Charge (APC) payment has elapsed. Please contact the editorial office at <strong>editorial@wisdomj.in</strong> for further details.</p>`
          : `<p>This is your daily reminder regarding the APC payment for your approved manuscript:</p>
             <div style="margin:18px 0; padding:16px; border-radius:10px; background:#fffbeb; border:1px solid #fde68a;">
               <div style="margin-bottom:8px;"><strong>Paper ID:</strong> ${escapeHtml(paperId)}</div>
               <div style="margin-bottom:8px;"><strong>Title:</strong> ${escapeHtml(title)}</div>
               <div><strong>Time Remaining to Pay APC:</strong> <span style="color:#b45309; font-weight:800;">${remainingDays} ${remainingDays === 1 ? 'day' : 'days'} left (out of 7 days)</span></div>
             </div>
             <p style="font-weight:700; color:#065f46;">Paper is approved subject to payment of APC. For more details, login to your dashboard.</p>`
      }
      ${ctaButtonHtml(`${getPortalUrl()}/portal/dashboard`, 'Open Author Dashboard')}
    `,
  });

  return sendResendEmail({ to, subject, html });
}

export async function sendEditorApprovalNeededEmail({
  to,
  editorName,
  paperId,
  paperMongoId,
  title,
  finalScore,
  suggestedLabel,
}) {
  const subject = `[Editor Approval Needed] ${paperId} — ${suggestedLabel} (${finalScore}/100) | WISDOM Journal`;

  const html = wrapEmailLayout({
    title: 'Editorial Approval Required',
    subtitle: `${paperId} • ${suggestedLabel}`,
    bodyHtml: `
      <p>Dear ${escapeHtml(editorName || 'Editor')},</p>
      <p>Peer reviews for the manuscript below are complete and require your editorial approval before notifying the author(s):</p>
      <div style="margin:18px 0; padding:16px; border-radius:10px; background:#fffbeb; border:1px solid #fde68a;">
        <div style="margin-bottom:8px;"><strong>Paper ID:</strong> ${escapeHtml(paperId)}</div>
        <div style="margin-bottom:8px;"><strong>Title:</strong> ${escapeHtml(title)}</div>
        <div style="margin-bottom:8px;"><strong>Average Review Score:</strong> ${finalScore} / 100</div>
        <div><strong>Suggested Action:</strong> <span style="color:#d97706; font-weight:700;">${escapeHtml(suggestedLabel)}</span></div>
      </div>
      <p>Please review the individual reviewer scores and feedback in the Editor Desk and approve the revision request.</p>
      ${ctaButtonHtml(`${getPortalUrl()}/portal/editor/paper/${paperMongoId}`, 'Review & Approve in Editor Desk')}
    `,
  });

  return sendResendEmail({ to, subject, html });
}

export async function sendReviewerAssignedEmail({
  to,
  name,
  paperId,
  title,
  deadline,
  isRevision = false,
}) {
  const deadlineStr = deadline
    ? new Date(deadline).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : '14 days from acceptance';
  const subject = isRevision
    ? `[REVISION] Revised Manuscript Ready for Review — ${paperId} | WISDOM Journal`
    : `New Peer Review Assignment — ${paperId} | WISDOM Journal`;

  const html = wrapEmailLayout({
    title: isRevision
      ? 'Revised Manuscript Assigned for Re-Review'
      : 'New Manuscript Assigned for Review',
    subtitle: `Paper ID: ${paperId}${isRevision ? ' • REVISION' : ''}`,
    bodyHtml: `
      <p>Dear ${escapeHtml(name || 'Reviewer')},</p>
      <p>${
        isRevision
          ? 'The author(s) have submitted a <strong>revised manuscript</strong> following editorial revision feedback. It has been assigned to you for re-review on the <strong>WISDOM Paper Management Portal</strong>.'
          : 'You have been assigned a new manuscript for double-blinded peer review on the <strong>WISDOM Paper Management Portal</strong>.'
      }</p>
      <div style="margin:18px 0; padding:16px; border-radius:10px; background:#f8fafc; border:1px solid #e2e8f0;">
        <div style="margin-bottom:8px;"><strong>Paper ID:</strong> <span style="color:#4f46e5; font-weight:700;">${escapeHtml(paperId)}</span></div>
        <div style="margin-bottom:8px;"><strong>Title:</strong> ${escapeHtml(title)}</div>
        <div><strong>Target Review Deadline:</strong> ${escapeHtml(deadlineStr)} (14 days from acceptance)</div>
      </div>
      <p>Please sign in to your Reviewer Dashboard to accept or decline this assignment and access the manuscript.</p>
      ${ctaButtonHtml(`${getPortalUrl()}/portal/reviewer`, 'Open Reviewer Portal')}
    `,
  });

  return sendResendEmail({ to, subject, html });
}

export async function sendPaymentReceiptEmail({
  to,
  name,
  paperId,
  title,
  paymentId,
  orderId,
  apcAmount,
  hardcopyCount,
  hardcopyAmount,
  postageAmount,
  totalAmount,
  shippingAddress,
  shippingAddresses,
  isEditorialCopy = false,
}) {
  const subject = isEditorialCopy
    ? `[Editorial Notice] Payment Received (${paperId}) — ₹${totalAmount} | WISDOM Journal`
    : `Payment & Order Receipt (${paperId}) — ₹${totalAmount} | WISDOM Journal`;

  const addresses =
    Array.isArray(shippingAddresses) && shippingAddresses.length > 0
      ? shippingAddresses
      : shippingAddress
        ? [shippingAddress]
        : [];

  const shippingHtml =
    hardcopyCount > 0 && addresses.length > 0
      ? `<div style="margin:16px 0; padding:14px 16px; border-radius:10px; background:#f8fafc; border:1px solid #e2e8f0;">
          <div style="font-size:12px; font-weight:700; text-transform:uppercase; color:#64748b; margin-bottom:8px;">Hardcopy Delivery Details (${hardcopyCount} ${hardcopyCount === 1 ? 'copy' : 'copies'})</div>
          ${addresses
            .map(
              (addr, idx) => `
              <div style="margin-bottom:${idx < addresses.length - 1 ? '10px' : '0'}; padding-bottom:${idx < addresses.length - 1 ? '10px' : '0'}; border-bottom:${idx < addresses.length - 1 ? '1px solid #e2e8f0' : 'none'};">
                <div style="font-size:12px; font-weight:700; color:#4f46e5;">Book #${idx + 1}</div>
                <div><strong>${escapeHtml(addr?.recipientName || '')}</strong></div>
                <div>${escapeHtml(addr?.addressLine || '')}</div>
                <div>${escapeHtml(addr?.city || '')}, ${escapeHtml(addr?.state || '')} — ${escapeHtml(addr?.postalCode || '')}</div>
                <div>${escapeHtml(addr?.country || '')}</div>
                <div>Phone: ${escapeHtml(addr?.phoneCode || '')} ${escapeHtml(addr?.phone || '')}</div>
              </div>`
            )
            .join('')}
        </div>`
      : '';

  const html = wrapEmailLayout({
    title: isEditorialCopy ? 'New Payment & Order Received' : 'Payment & Order Confirmed',
    subtitle: `Paper ID: ${paperId} • Razorpay Payment ID: ${paymentId}`,
    bodyHtml: `
      <p>${isEditorialCopy ? 'Hello Editorial Office,' : `Dear ${escapeHtml(name || 'Author')},`}</p>
      <p>${
        isEditorialCopy
          ? `A payment has been verified and captured for manuscript <strong>${escapeHtml(title)}</strong> (${escapeHtml(paperId)}).`
          : `We have received your payment for <strong>${escapeHtml(title)}</strong> (${escapeHtml(paperId)}).`
      }</p>
      <div style="margin:18px 0; padding:16px; border-radius:10px; background:#f8fafc; border:1px solid #e2e8f0;">
        <div style="margin-bottom:6px;"><strong>Razorpay Order ID:</strong> ${escapeHtml(orderId)}</div>
        <div style="margin-bottom:10px;"><strong>Razorpay Payment ID:</strong> ${escapeHtml(paymentId)}</div>
        ${apcAmount > 0 ? `<div style="margin-bottom:4px;">Digital APC: <strong>₹${apcAmount}</strong></div>` : ''}
        ${hardcopyCount > 0 ? `<div style="margin-bottom:4px;">Hardcopy Journal (${hardcopyCount}): <strong>₹${hardcopyAmount}</strong></div>` : ''}
        ${hardcopyCount > 0 ? `<div style="margin-bottom:6px;">Postage (${postageAmount > 0 ? 'International' : 'Domestic Free'}): <strong>${postageAmount > 0 ? `₹${postageAmount}` : 'Free'}</strong></div>` : ''}
        <div style="padding-top:8px; border-top:1px solid #cbd5e1; font-size:16px;"><strong>Total Paid: ₹${totalAmount}</strong></div>
      </div>
      ${shippingHtml}
      ${ctaButtonHtml(`${getPortalUrl()}${isEditorialCopy ? '/portal/admin' : '/portal/dashboard'}`, isEditorialCopy ? 'Open Admin Portal' : 'Open Author Dashboard')}
    `,
  });

  return sendResendEmail({ to, subject, html });
}

export async function sendOwnerPaymentPlainEmail({
  to = 'ganguli.sabyasachi2705@gmail.com',
  paidAt,
  paperId,
  title,
  name,
  email,
  contact,
  nationalityTier,
  includeApc,
  apcAmount,
  hardcopyCount,
  hardcopyAmount,
  postageAmount,
  totalAmount,
  orderId,
  paymentId,
  signature,
  shippingAddress,
  shippingAddresses,
}) {
  const addresses =
    Array.isArray(shippingAddresses) && shippingAddresses.length > 0
      ? shippingAddresses
      : shippingAddress
        ? [shippingAddress]
        : [];

  const addressLines =
    hardcopyCount > 0 && addresses.length > 0
      ? addresses
          .map(
            (a, i) =>
              `Book #${i + 1}: ${a?.recipientName || ''}, ${a?.addressLine || ''}, ${a?.city || ''}, ${a?.state || ''} - ${a?.postalCode || ''}, ${a?.country || ''} (Phone: ${a?.phoneCode || ''} ${a?.phone || ''})`
          )
          .join('\n')
      : 'N/A (Digital APC Only)';

  const text = [
    `WISDOM PORTAL - PAYMENT RECEIVED`,
    `================================`,
    `Date: ${new Date(paidAt || Date.now()).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
    `Paper ID: ${paperId}`,
    `Title: ${title}`,
    ``,
    `Payer Details:`,
    `Name: ${name || '-'}`,
    `Email: ${email || '-'}`,
    `Contact: ${contact || '-'}`,
    `Tier: ${nationalityTier || '-'}`,
    ``,
    `Order & Breakdown:`,
    `Digital APC Included: ${includeApc ? `Yes (Rs ${apcAmount})` : 'No'}`,
    `Hardcopy Qty: ${hardcopyCount || 0} (Rs ${hardcopyAmount || 0})`,
    `Postage: Rs ${postageAmount || 0}`,
    `Total Paid: Rs ${totalAmount}`,
    ``,
    `Delivery Address(es):`,
    addressLines,
    ``,
    `Razorpay Transaction Details:`,
    `Razorpay Order ID: ${orderId || '-'}`,
    `Razorpay Payment ID: ${paymentId || '-'}`,
    `Razorpay Signature: ${signature || '-'}`,
  ].join('\n');

  return sendResendEmail({
    to,
    subject: `Payment Rs ${totalAmount} | ${paperId} | ${paymentId}`,
    text,
  });
}
