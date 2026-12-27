const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');


const prisma = require('../lib/prisma'); // shared, small pool

const SALT_ROUNDS = 12;
const TOKEN_EXPIRY = '8h'; // One school work-day

// ── POST /api/auth/login ──────────────────────────────────────
const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    // 1. Find user by email
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
      select: {
        id: true,
        name: true,
        email: true,
        passwordHash: true,
        roles: true,
        profilePicUrl: true,
        createdAt: true,
      },
    });

    if (!user) {
      // Generic message — don't reveal whether email exists
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // 2. Verify password against bcrypt hash
    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // 3. Sign JWT — include userId, name, email, roles
    const payload = {
      userId: user.id,
      name: user.name,
      email: user.email,
      roles: user.roles,
    };
    const token = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: TOKEN_EXPIRY,
    });

    // 4. Return user profile (no passwordHash) and set cookie
    const { passwordHash: _, ...safeUser } = user;
    
    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      maxAge: 24 * 60 * 60 * 1000 // 24 hours
    });

    return res.status(200).json({
      user: safeUser,
    });
  } catch (err) {
    console.error('[authController.login]', err);
    return res.status(500).json({ error: 'Internal server error.' });
  }
};

// ── GET /api/auth/me ─────────────────────────────────────────
// Requires authenticate middleware — req.user is set by it.
const me = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.userId },
      select: {
        id: true,
        name: true,
        email: true,
        roles: true,
        profilePicUrl: true,
        createdAt: true,
      },
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    return res.status(200).json({ user });
  } catch (err) {
    console.error('[authController.me]', err);
    return res.status(500).json({ error: 'Internal server error.' });
  }
};

// ── POST /api/auth/logout ────────────────────────────────────────
const logout = (req, res) => {
  res.clearCookie('token');
  return res.status(200).json({ message: 'Logged out successfully.' });
};

// -- GET /api/auth/setup-status --
// A brand-new site (no users yet) lets its first visitor create the admin account.
const setupStatus = async (req, res) => {
  try {
    const needsAdmin = (await prisma.user.count()) === 0;
    return res.json({ needsAdmin, needsKey: needsAdmin && !!process.env.SETUP_KEY });
  } catch (err) {
    console.error('[authController.setupStatus]', err);
    return res.status(500).json({ error: 'Internal server error.' });
  }
};

// -- POST /api/auth/first-admin { name, email, password, setupKey? } --
// Works ONLY while the site has no users at all. If SETUP_KEY is set on the server it must match.
const firstAdmin = async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'That email address does not look right.' });
    if (password.length < 10) return res.status(400).json({ error: 'Password must be at least 10 characters.' });
    if (process.env.SETUP_KEY && String(req.body?.setupKey || '') !== process.env.SETUP_KEY) {
      return res.status(403).json({ error: 'The setup key is not correct.' });
    }
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const { blankSchool } = require('../lib/school');
    const user = await prisma.$transaction(async (tx) => {
      if ((await tx.user.count()) > 0) return null;
      if (!(await tx.appSetting.findUnique({ where: { key: 'school_profile' } }))) {
        await tx.appSetting.create({ data: { key: 'school_profile', value: blankSchool() } });
      }
      return tx.user.create({ data: { name, email, passwordHash, roles: ['Admin'] }, select: { id: true, name: true, email: true, roles: true, profilePicUrl: true, createdAt: true } });
    }, { isolationLevel: 'Serializable' });
    if (!user) return res.status(409).json({ error: 'This site is already set up. Please sign in.' });

    const token = jwt.sign({ userId: user.id, name: user.name, email: user.email, roles: user.roles }, process.env.JWT_SECRET, { expiresIn: TOKEN_EXPIRY });
    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      maxAge: 24 * 60 * 60 * 1000,
    });
    return res.status(201).json({ user });
  } catch (err) {
    console.error('[authController.firstAdmin]', err);
    return res.status(500).json({ error: 'Internal server error.' });
  }
};

module.exports = { login, me, logout, setupStatus, firstAdmin };
