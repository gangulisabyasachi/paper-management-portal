import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Paper from '@/models/Paper';
import PaymentOrder from '@/models/PaymentOrder';
import { verifyPortalSession } from '@/lib/portal/session';
import { calculatePaperOrderPricing } from '@/lib/portal/pricing';

export async function POST(request) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      return NextResponse.json(
        { error: 'Razorpay credentials are not configured on the server.' },
        { status: 500 }
      );
    }

    const body = await request.json();
    const paperMongoId = body?.paperId;
    const includeApc = body?.includeApc !== false;
    const hardcopyCount = Number(body?.hardcopyCount) || 0;
    const sameAddress = body?.sameAddress !== false;
    const rawAddresses = Array.isArray(body?.shippingAddresses)
      ? body.shippingAddresses
      : body?.shippingAddress
        ? [body.shippingAddress]
        : [];

    if (!paperMongoId) {
      return NextResponse.json({ error: 'Paper ID is required.' }, { status: 400 });
    }

    await connectDB();
    const paper = await Paper.findById(paperMongoId);
    if (!paper) {
      return NextResponse.json({ error: 'Paper not found.' }, { status: 404 });
    }

    if (
      paper.submittedBy.toString() !== session.userId &&
      session.role !== 'admin'
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (paper.status !== 'accepted') {
      return NextResponse.json(
        { error: 'Payments and hardcopy orders are available only for accepted papers.' },
        { status: 400 }
      );
    }

    if (!paper.apcPaid && !includeApc) {
      return NextResponse.json(
        { error: 'Digital APC must be paid before or together with ordering hardcopy books.' },
        { status: 400 }
      );
    }

    const totalAuthors = Math.max(1, paper.authors?.length || 1);
    const alreadyOrdered = Math.max(0, Number(paper.hardcopyOrderedCount) || 0);
    const remainingAllowed = Math.max(0, totalAuthors - alreadyOrdered);
    if (hardcopyCount < 0 || hardcopyCount > remainingAllowed) {
      return NextResponse.json(
        {
          error:
            remainingAllowed === 0
              ? `All ${totalAuthors} allowed hardcopy book(s) have already been ordered. Contact editorial@wisdomj.in for more copies.`
              : `You have already ordered ${alreadyOrdered} book(s). You can order up to ${remainingAllowed} more copy/copies.`,
        },
        { status: 400 }
      );
    }

    const normalizedAddresses = [];
    if (hardcopyCount > 0) {
      const reqFields = [
        'recipientName',
        'country',
        'addressLine',
        'city',
        'state',
        'postalCode',
        'phone',
      ];
      for (let i = 0; i < hardcopyCount; i++) {
        const src = sameAddress ? rawAddresses[0] : rawAddresses[i];
        for (const field of reqFields) {
          if (!src?.[field]?.toString().trim()) {
            return NextResponse.json(
              {
                error: `Please complete all delivery address fields for Book #${i + 1} (missing ${field}).`,
              },
              { status: 400 }
            );
          }
        }
        const isIndia = src.country.toString().trim().toLowerCase() === 'india';
        normalizedAddresses.push({
          recipientName: src.recipientName.toString().trim(),
          country: src.country.toString().trim(),
          addressLine: src.addressLine.toString().trim(),
          city: src.city.toString().trim(),
          state: src.state.toString().trim(),
          postalCode: src.postalCode.toString().trim(),
          phoneCountry: isIndia ? 'India (+91)' : (src.phoneCountry || '').toString().trim(),
          phoneCode: isIndia ? '+91' : (src.phoneCode || '').toString().trim(),
          phone: src.phone.toString().replace(/\D/g, '').trim(),
        });
      }
    }

    const breakdown = calculatePaperOrderPricing({
      paper,
      includeApc,
      hardcopyCount,
      shippingAddresses: normalizedAddresses,
      sameAddress,
    });

    if (breakdown.totalAmount <= 0) {
      return NextResponse.json(
        { error: 'Nothing payable selected. APC is already paid and 0 hardcopies selected.' },
        { status: 400 }
      );
    }

    const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: breakdown.totalAmount * 100, // INR paise
        currency: 'INR',
        receipt: `${paper.paperId}_${Date.now()}`.slice(0, 40),
        notes: {
          paperId: paper.paperId,
          includeApc: String(breakdown.shouldChargeApc),
          hardcopyCount: String(breakdown.hardcopyCount),
          nationalityTier: breakdown.nationalityTier,
        },
      }),
    });

    const rzpOrder = await rzpRes.json().catch(() => ({}));
    if (!rzpRes.ok || !rzpOrder?.id) {
      console.error('Razorpay order creation failed:', rzpOrder);
      return NextResponse.json(
        { error: rzpOrder?.error?.description || 'Failed to create Razorpay order.' },
        { status: 502 }
      );
    }

    await PaymentOrder.create({
      paper: paper._id,
      paperId: paper.paperId,
      user: session.userId,
      nationalityTier: breakdown.nationalityTier,
      includeApc: breakdown.shouldChargeApc,
      hardcopyCount: breakdown.hardcopyCount,
      apcAmount: breakdown.apcAmount,
      hardcopyAmount: breakdown.hardcopyAmount,
      postageAmount: breakdown.postageAmount,
      totalAmount: breakdown.totalAmount,
      currency: 'INR',
      shippingAddress: hardcopyCount > 0 ? normalizedAddresses[0] : undefined,
      shippingAddresses: hardcopyCount > 0 ? normalizedAddresses : [],
      sameAddress,
      razorpayOrderId: rzpOrder.id,
      status: 'created',
    });

    return NextResponse.json({
      keyId,
      orderId: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
      breakdown,
    });
  } catch (error) {
    console.error('POST /api/portal/payments/create-order error:', error);
    return NextResponse.json(
      { error: 'Failed to initialize payment.' },
      { status: 500 }
    );
  }
}
