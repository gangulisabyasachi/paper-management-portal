import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { connectDB } from '@/lib/db';
import PortalUser from '@/models/PortalUser';
import { verifyAndConsumeOtp } from '@/lib/portal/otp';
import logActivity from '@/lib/portal/activityLogger';

export async function POST(request) {
  try {
    const body = await request.json();
    const email = body?.email?.toString().trim().toLowerCase();
    const otp = body?.otp?.toString().trim();
    const newPassword = body?.newPassword?.toString();

    if (!email || !otp || !newPassword) {
      return NextResponse.json(
        { error: 'Email, OTP code, and new password are required.' },
        { status: 400 }
      );
    }

    if (newPassword.length < 8) {
      return NextResponse.json(
        { error: 'New password must be at least 8 characters long.' },
        { status: 400 }
      );
    }

    await connectDB();

    const verification = await verifyAndConsumeOtp(email, 'password_reset', otp);
    if (!verification.valid) {
      return NextResponse.json({ error: verification.error }, { status: 400 });
    }

    const user = await PortalUser.findOne({ email });
    if (!user) {
      return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
    }

    user.password = await bcrypt.hash(newPassword, 12);
    user.loginAttempts = 0;
    user.lockUntil = undefined;
    await user.save();

    await logActivity({
      userId: user._id,
      action: 'PASSWORD_RESET',
      targetModel: 'PortalUser',
      targetId: user._id,
      details: { email: user.email },
    });

    return NextResponse.json({
      reset: true,
      message: 'Password updated successfully. You can now sign in.',
    });
  } catch (error) {
    console.error('Reset password error:', error);
    return NextResponse.json(
      { error: 'Failed to reset password. Please try again.' },
      { status: 500 }
    );
  }
}
