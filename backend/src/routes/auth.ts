import bcrypt from 'bcryptjs';
import { Router } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { config } from '../config';
import { pool } from '../db/pool';
import { hashVerificationToken, issueVerificationToken, verificationUrl } from '../lib/email-verification';
import { assertFormToken, assertHoneypot } from '../lib/form-guard';
import { ApiError, asyncHandler, isLocalRequest } from '../lib/http';
import { signToken } from '../lib/jwt';
import { assertLoginAllowed, clearLoginFailures, recordLoginFailure } from '../lib/login-lockout';
import { sendVerificationEmail } from '../lib/mail';
import { notifyNewRegistration } from '../lib/notifications';
import {
  loginSchema,
  registerSchema,
  resendVerificationSchema,
  updateProfileSchema,
  verifyEmailSchema,
} from '../lib/schemas';
import { findUserById, findUserWithPassword, mapUser } from '../lib/users';
import { rateLimit } from '../lib/rate-limit';
import { assertTurnstile } from '../lib/turnstile';
import { requireAuth, requireRole } from '../middleware/auth';
import { deleteUpload, uploadAvatar } from '../middleware/upload';

export const authRouter = Router();

const SALT_ROUNDS = 10;

const registerLimiter = rateLimit({
  name: 'register',
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: 'Too many sign-up attempts from this network. Please try again later.',
});

const loginLimiter = rateLimit({
  name: 'login',
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many sign-in attempts from this network. Please wait a few minutes and try again.',
});

const verificationLimiter = rateLimit({
  name: 'verification',
  windowMs: 60 * 60 * 1000,
  max: 60,
  message: 'Too many verification attempts. Please try again later.',
});

const resendLimiter = rateLimit({
  name: 'resend-verification',
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: 'Too many verification emails requested. Please try again later.',
});

const profileLimiter = rateLimit({
  name: 'profile-write',
  windowMs: 60 * 60 * 1000,
  max: 60,
  message: 'Too many profile changes. Please try again later.',
});

const avatarLimiter = rateLimit({
  name: 'avatar-write',
  windowMs: 60 * 60 * 1000,
  max: 20,
  message: 'Too many photo uploads. Please try again later.',
});

async function assertDepartmentBelongsToSchool(schoolId: number, departmentId: number): Promise<void> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT id FROM departments WHERE id = ? AND school_id = ? LIMIT 1',
    [departmentId, schoolId],
  );
  if (!rows[0]) {
    throw new ApiError(422, 'That department does not belong to the selected school.', {
      departmentId: 'Pick a department in the selected school.',
    });
  }
}

authRouter.post(
  '/register',
  registerLimiter,
  asyncHandler(async (req, res) => {
    assertHoneypot(req);
    assertFormToken(req);
    await assertTurnstile(req, 'register');
    const input = registerSchema.parse(req.body);

    const [existing] = await pool.execute<RowDataPacket[]>(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [input.email],
    );
    if (existing[0]) {
      throw new ApiError(409, 'An account with this email already exists.', {
        email: 'This email is already registered.',
      });
    }

    if (input.schoolId && input.departmentId) {
      await assertDepartmentBelongsToSchool(input.schoolId, input.departmentId);
    }

    const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);

    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO users (full_name, email, password_hash, role, school_id, department_id, level, matric_no)
       VALUES (?, ?, ?, 'student', ?, ?, ?, ?)`,
      [
        input.fullName,
        input.email,
        passwordHash,
        input.schoolId ?? null,
        input.departmentId ?? null,
        input.level || null,
        input.matricNo || null,
      ],
    );

    const user = await findUserById(result.insertId);
    if (!user) throw new ApiError(500, 'Could not create your account. Please try again.');

    // Operational alert for superadmins only; never blocks or slows the response.
    void notifyNewRegistration(user.id);

    const rawToken = await issueVerificationToken(user.id);
    const verifyUrl = verificationUrl(rawToken);
    const delivery = await sendVerificationEmail({ to: user.email, name: user.fullName, url: verifyUrl });

    if (config.env !== 'production') {
      // eslint-disable-next-line no-console
      console.log(`[auth] verification link for ${user.email}: ${verifyUrl}`);
    }

    res.status(201).json({
      user,
      verificationSent: delivery.ok,
      // Outside production the link is returned so development does not depend
      // on a live email provider.
      ...(config.env !== 'production' ? { devVerifyUrl: verifyUrl } : {}),
    });
  }),
);

authRouter.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    assertHoneypot(req);
    assertFormToken(req);
    await assertTurnstile(req, 'login');
    const input = loginSchema.parse(req.body);
    const local = isLocalRequest(req);
    if (!local) assertLoginAllowed(input.email);

    const row = await findUserWithPassword(input.email);

    // Compare against a dummy hash when the user is unknown so timing stays similar.
    const hash = row?.password_hash ?? '$2a$10$CwTycUXWue0Thq9StjUM0uJ8DrsdJvQ0mUuV/1/hGGK5Y5u.rT8vS';
    const valid = await bcrypt.compare(input.password, hash);

    if (!row || !valid) {
      if (!local) recordLoginFailure(input.email);
      throw new ApiError(401, 'Email or password is incorrect.');
    }

    if (!local) clearLoginFailures(input.email);

    if (!row.email_verified) {
      throw new ApiError(
        403,
        'Please verify your email address before signing in. Check your inbox for the link we sent when you registered.',
      );
    }

    const user = mapUser(row);
    res.json({ token: signToken(user.id, user.role), user });
  }),
);

/** Confirms an email address and signs the user in. */
authRouter.post(
  '/verify-email',
  verificationLimiter,
  asyncHandler(async (req, res) => {
    const input = verifyEmailSchema.parse(req.body);
    const tokenHash = hashVerificationToken(input.token);

    const [rows] = await pool.execute<Array<RowDataPacket & { id: number }>>(
      `SELECT id FROM users
        WHERE email_verification_token = ?
          AND email_verification_expires IS NOT NULL
          AND email_verification_expires > ?
        LIMIT 1`,
      [tokenHash, Math.floor(Date.now() / 1000)],
    );

    const row = rows[0];
    if (!row) {
      throw new ApiError(400, 'This verification link is invalid or has expired. Request a new one and try again.');
    }

    await pool.execute(
      `UPDATE users
          SET email_verified = 1,
              email_verification_token = NULL,
              email_verification_expires = NULL,
              email_verification_sent_at = NULL
        WHERE id = ?`,
      [row.id],
    );

    const user = await findUserById(row.id);
    if (!user) throw new ApiError(404, 'Account not found.');

    res.json({ token: signToken(user.id, user.role), user });
  }),
);

/** Sends a fresh verification link. The response never reveals whether the account exists. */
authRouter.post(
  '/resend-verification',
  resendLimiter,
  asyncHandler(async (req, res) => {
    const input = resendVerificationSchema.parse(req.body);
    const row = await findUserWithPassword(input.email);

    if (!row || row.email_verified) {
      res.json({ sent: true });
      return;
    }

    const now = Math.floor(Date.now() / 1000);
    const sentAt = Number(row.email_verification_sent_at ?? 0);
    if (now - sentAt < config.emailVerification.resendCooldownSeconds) {
      res.json({ sent: true });
      return;
    }

    const rawToken = await issueVerificationToken(row.id);
    const verifyUrl = verificationUrl(rawToken);
    const delivery = await sendVerificationEmail({ to: row.email, name: row.full_name, url: verifyUrl });

    if (config.env !== 'production') {
      // eslint-disable-next-line no-console
      console.log(`[auth] verification link for ${row.email}: ${verifyUrl}`);
    }

    res.json({
      sent: delivery.ok,
      ...(config.env !== 'production' ? { devVerifyUrl: verifyUrl } : {}),
    });
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await findUserById(req.user!.id);
    if (!user) throw new ApiError(404, 'Account not found.');
    res.json({ user });
  }),
);

authRouter.patch(
  '/me',
  requireAuth,
  profileLimiter,
  asyncHandler(async (req, res) => {
    const input = updateProfileSchema.parse(req.body);
    const current = await findUserById(req.user!.id);
    if (!current) throw new ApiError(404, 'Account not found.');

    const schoolId = input.schoolId === undefined ? current.schoolId : input.schoolId;
    const departmentId = input.departmentId === undefined ? current.departmentId : input.departmentId;

    if (schoolId && departmentId) {
      await assertDepartmentBelongsToSchool(schoolId, departmentId);
    }

    await pool.execute(
      `UPDATE users
         SET full_name = ?, school_id = ?, department_id = ?, level = ?, matric_no = ?, bio = ?
       WHERE id = ?`,
      [
        input.fullName ?? current.fullName,
        schoolId,
        departmentId,
        input.level === undefined ? current.level : input.level,
        input.matricNo === undefined ? current.matricNo : input.matricNo,
        input.bio === undefined ? current.bio : input.bio,
        current.id,
      ],
    );

    const user = await findUserById(current.id);
    res.json({ user });
  }),
);

/** Upload or replace the signed-in user's profile picture. */
authRouter.post(
  '/me/avatar',
  requireAuth,
  avatarLimiter,
  uploadAvatar,
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError(400, 'Choose an image to upload.');

    const current = await findUserById(req.user!.id);
    if (!current) {
      deleteUpload(`/uploads/avatars/${req.user!.id}/${req.file.filename}`);
      throw new ApiError(404, 'Account not found.');
    }

    const relativePath = `/uploads/avatars/${current.id}/${req.file.filename}`;

    try {
      await pool.execute('UPDATE users SET avatar_path = ? WHERE id = ?', [relativePath, current.id]);
    } catch (error) {
      deleteUpload(relativePath);
      throw error;
    }

    // The previous picture is no longer referenced, so reclaim its disk space.
    deleteUpload(current.avatarPath);

    const user = await findUserById(current.id);
    res.json({ user });
  }),
);

/** Remove the profile picture and fall back to the initials avatar. */
authRouter.delete(
  '/me/avatar',
  requireAuth,
  avatarLimiter,
  asyncHandler(async (req, res) => {
    const current = await findUserById(req.user!.id);
    if (!current) throw new ApiError(404, 'Account not found.');

    await pool.execute('UPDATE users SET avatar_path = NULL WHERE id = ?', [current.id]);
    deleteUpload(current.avatarPath);

    const user = await findUserById(current.id);
    res.json({ user });
  }),
);

/** Admin-only user lookup. Returns the full record, including the matric number, so it must never be reachable by students. */
authRouter.get(
  '/lookup/:id',
  requireAuth,
  requireRole('admin', 'superadmin'),
  asyncHandler(async (req, res) => {
    const user = await findUserById(Number(req.params.id));
    if (!user) throw new ApiError(404, 'User not found.');
    res.json({ user });
  }),
);
