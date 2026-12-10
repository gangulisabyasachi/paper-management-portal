import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { connectDB } from '@/lib/db';
import Paper from '@/models/Paper';
import PaymentOrder from '@/models/PaymentOrder';
import PortalUser from '@/models/PortalUser';
import { verifyPortalSession } from '@/lib/portal/session';
import logActivity from '@/lib/portal/activityLogger';
import {
  sendPaymentReceiptEmail,
  sendOwnerPaymentPlainEmail,
} from '@/lib/portal/email';

export async function POST(request) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      return NextResponse.json(
        { error: 'Razorpay secret is not configured.' },
        { status: 500 }
      );
    }

    const body = await request.json();
    const razorpay_order_id = body?.razorpay_order_id;
    const razorpay_payment_id = body?.razorpay_payment_id;
    const razorpay_signature = body?.razorpay_signature;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return NextResponse.json(
        { error: 'Missing Razorpay payment verification fields.' },
        { status: 400 }
      );
    }

    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    if (expectedSignature !== razorpay_signature) {
      return NextResponse.json(
        { error: 'Payment signature verification failed.' },
        { status: 400 }
      );
    }

    await connectDB();
    const order = await PaymentOrder.findOne({ razorpayOrderId: razorpay_order_id });
    if (!order) {
      return NextResponse.json({ error: 'Payment order not found.' }, { status: 404 });
    }

    if (order.user.toString() !== session.userId && session.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (order.status === 'paid') {
      return NextResponse.json({ verified: true, order });
    }

    order.razorpayPaymentId = razorpay_payment_id;
    order.razorpaySignature = razorpay_signature;
    order.status = 'paid';
    order.paidAt = new Date();
    await order.save();

    const paper = await Paper.findById(order.paper);
    if (paper) {
      if (order.includeApc) {
        paper.apcPaid = true;
        paper.apcPaidAt = new Date();
      }
      if (order.hardcopyCount > 0) {
        paper.hardcopyOrderedCount =
          (paper.hardcopyOrderedCount || 0) + order.hardcopyCount;
      }
      await paper.save();
    }

    await logActivity({
      userId: session.userId,
      action: 'PAYMENT_COMPLETED',
      targetModel: 'Paper',
      targetId: order.paper,
      details: {
        paperId: order.paperId,
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        totalAmount: order.totalAmount,
        includeApc: order.includeApc,
        hardcopyCount: order.hardcopyCount,
      },
    });

    try {
      const user = await PortalUser.findById(order.user).select('name email').lean();
      const authorEmails = (paper?.authors || []).map((a) => a.email);
      const authorRecipients = Array.from(
        new Set([user?.email, ...authorEmails].filter(Boolean))
      );
      const editorialEmail = process.env.ADMIN_NOTIFY_EMAIL || 'editorial@wisdomj.in';

      const sharedPayload = {
        name: user?.name || paper?.authors?.[0]?.name,
        paperId: order.paperId,
        title: paper?.title || order.paperId,
        paymentId: razorpay_payment_id,
        orderId: razorpay_order_id,
        apcAmount: order.apcAmount,
        hardcopyCount: order.hardcopyCount,
        hardcopyAmount: order.hardcopyAmount,
        postageAmount: order.postageAmount,
        totalAmount: order.totalAmount,
        shippingAddress: order.shippingAddress,
        shippingAddresses: order.shippingAddresses,
      };

      const ownerEmail =
        process.env.OWNER_NOTIFY_EMAIL || 'ganguli.sabyasachi2705@gmail.com';
      const firstAuthor = paper?.authors?.[0] || {};
      const contactStr = firstAuthor.phone
        ? `${firstAuthor.phoneCode ? `${firstAuthor.phoneCode} ` : ''}${firstAuthor.phone}`
        : '-';

      await Promise.allSettled([
        authorRecipients.length > 0
          ? sendPaymentReceiptEmail({
              ...sharedPayload,
              to: authorRecipients,
              isEditorialCopy: false,
            })
          : Promise.resolve(),
        sendPaymentReceiptEmail({
          ...sharedPayload,
          to: editorialEmail,
          isEditorialCopy: true,
        }),
        sendOwnerPaymentPlainEmail({
          to: ownerEmail,
          paidAt: order.paidAt,
          paperId: order.paperId,
          title: paper?.title || order.paperId,
          name: user?.name || firstAuthor.name,
          email: user?.email || firstAuthor.email,
          contact: contactStr,
          nationalityTier: order.nationalityTier,
          includeApc: order.includeApc,
          apcAmount: order.apcAmount,
          hardcopyCount: order.hardcopyCount,
          hardcopyAmount: order.hardcopyAmount,
          postageAmount: order.postageAmount,
          totalAmount: order.totalAmount,
          orderId: razorpay_order_id,
          paymentId: razorpay_payment_id,
          signature: razorpay_signature,
          shippingAddress: order.shippingAddress,
          shippingAddresses: order.shippingAddresses,
        }),
      ]);
    } catch (emailErr) {
      console.warn('Payment receipt email warning:', emailErr?.message);
    }

    return NextResponse.json({ verified: true, order, paper });
  } catch (error) {
    console.error('POST /api/portal/payments/verify error:', error);
    return NextResponse.json(
      { error: 'Failed to verify payment.' },
      { status: 500 }
    );
  }
}
