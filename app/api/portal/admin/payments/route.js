import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import PaymentOrder from '@/models/PaymentOrder';
import Paper from '@/models/Paper';
import PortalUser from '@/models/PortalUser';
import { verifyPortalSession } from '@/lib/portal/session';

export async function GET(request) {
  try {
    const session = await verifyPortalSession();
    if (!session?.userId || session.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await connectDB();

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') || 'paid';
    const query = status === 'all' ? {} : { status };

    const orders = await PaymentOrder.find(query)
      .populate('paper', 'paperId title authors effectiveNationality')
      .populate('user', 'name email phoneCountry phoneCode phone affiliation')
      .sort({ paidAt: -1, createdAt: -1 })
      .lean();

    return NextResponse.json({ orders });
  } catch (error) {
    console.error('GET /api/portal/admin/payments error:', error);
    return NextResponse.json(
      { error: 'Failed to load payment orders.' },
      { status: 500 }
    );
  }
}
