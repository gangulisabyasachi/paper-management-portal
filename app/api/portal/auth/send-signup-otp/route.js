import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import PortalUser from '@/models/PortalUser';
import { issueOtpRecord } from '@/lib/portal/otp';
import { sendOtpEmail } from '@/lib/portal/email';

export async function POST(request) {
  try {
    const body = await request.json();
    const name = body?.name?.toString().trim() || 'Author';
    const email = body?.email?.toString().trim().toLowerCase();

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email)) {
      return NextResponse.json(
        { error: 'Please provide a valid email address.' },
        { status: 400 }
      );
    }

    await connectDB();

    const existing = await PortalUser.findOne({ email }).lean();
    if (existing) {
      return NextResponse.json(
        { error: 'An account with this email already exists.' },
        { status: 409 }
      );
    }

    const otp = await issueOtpRecord(email, 'signup');
    await sendOtpEmail({ to: email, name, otp, purpose: 'signup' });

    return NextResponse.json({
      sent: true,
      message: `A 6-digit verification code has been sent to ${email}.`,
    });
  } catch (error) {
    console.error('Send signup OTP error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to send verification OTP.' },
      { status: 500 }
    );
  }
}
