import crypto from 'crypto';
import OtpVerification from '@/models/OtpVerification';

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_OTP_ATTEMPTS = 5;

export function generateNumericOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashOtp(email, purpose, otp) {
  return crypto
    .createHash('sha256')
    .update(`${email.toLowerCase().trim()}:${purpose}:${otp}`)
    .digest('hex');
}

export async function issueOtpRecord(email, purpose) {
  const normalizedEmail = email.toLowerCase().trim();
  const otp = generateNumericOtp();
  const otpHash = hashOtp(normalizedEmail, purpose, otp);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);

  await OtpVerification.deleteMany({ email: normalizedEmail, purpose });
  await OtpVerification.create({
    email: normalizedEmail,
    purpose,
    otpHash,
    attempts: 0,
    expiresAt,
  });

  return otp;
}

export async function verifyAndConsumeOtp(email, purpose, otpInput) {
  const normalizedEmail = email.toLowerCase().trim();
  const cleanOtp = (otpInput || '').toString().trim();

  if (!/^\d{6}$/.test(cleanOtp)) {
    return { valid: false, error: 'Please enter a valid 6-digit OTP code.' };
  }

  const record = await OtpVerification.findOne({
    email: normalizedEmail,
    purpose,
  }).sort({ createdAt: -1 });

  if (!record || record.expiresAt < new Date()) {
    return {
      valid: false,
      error: 'OTP has expired or was not found. Please request a new code.',
    };
  }

  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    await OtpVerification.deleteMany({ email: normalizedEmail, purpose });
    return {
      valid: false,
      error: 'Too many invalid OTP attempts. Please request a new code.',
    };
  }

  const candidateHash = hashOtp(normalizedEmail, purpose, cleanOtp);
  if (candidateHash !== record.otpHash) {
    record.attempts += 1;
    await record.save();
    return {
      valid: false,
      error: 'Incorrect verification code. Please check your email and try again.',
    };
  }

  await OtpVerification.deleteMany({ email: normalizedEmail, purpose });
  return { valid: true };
}
