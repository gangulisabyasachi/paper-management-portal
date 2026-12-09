import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import PortalUser from '@/models/PortalUser';
import { issueOtpRecord } from '@/lib/portal/otp';
import { sendOtpEmail } from '@/lib/portal/email';

export async function POST(request) {
  try {
    const body = await request.json();
    const email = body?.email?.toString().trim().toLowerCase();

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email)) {
      return NextResponse.json(
        { error: 'Please enter a valid email address.' },
        { status: 400 }
      );
    }

    await connectDB();

    const user = await PortalUser.findOne({ email }).select('name email status').lean();
    if (user && user.status === 'active') {
      const otp = await issueOtpRecord(email, 'password_reset');
      await sendOtpEmail({
        to: email,
        name: user.name,
        otp,
        purpose: 'password_reset',
      });
    }

    // Generic response to avoid account enumeration
    return NextResponse.json({
      sent: true,
      message:
        'If an active account exists for this email, a 6-digit password reset code has been sent.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    return NextResponse.json(
      { error: 'Failed to process password reset request.' },
      { status: 500 }
    );
  }
}
