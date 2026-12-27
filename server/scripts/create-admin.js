/**
 * create-admin.js — creates the FIRST admin of a new school's database.
 *
 *   ADMIN_NAME="Principal Name" ADMIN_EMAIL="admin@school.in" ADMIN_PASSWORD="a-long-password" \
 *     node scripts/create-admin.js
 *
 * Safe by design: it only ADDS one admin (never deletes anything), refuses an email that already
 * exists, and refuses a short password. The password is read from the environment, not printed.
 */
require('dotenv').config();
const bcrypt = require('bcryptjs');
const prisma = require('../lib/prisma');

(async () => {
  const name = (process.env.ADMIN_NAME || '').trim();
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!name || !email || !password) throw new Error('Set ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD first.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('ADMIN_EMAIL does not look like an email address.');
  if (password.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
  if (await prisma.user.findUnique({ where: { email } })) throw new Error(`${email} already exists. Nothing was changed.`);

  // A new school starts with neutral details (never another school's name); the setup guide replaces them
  const { blankSchool } = require('../lib/school');
  if (!(await prisma.appSetting.findUnique({ where: { key: 'school_profile' } }))) {
    const value = blankSchool();
    await prisma.appSetting.create({ data: { key: 'school_profile', value } });
  }
  const user = await prisma.user.create({ data: { name, email, passwordHash: await bcrypt.hash(password, 12), roles: ['Admin'] } });
  console.log(`✓ Admin created: ${user.email}. Log in; the setup guide will ask for your school's logo, name and classes.`);
})()
  .catch((e) => { console.error('✗', e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
