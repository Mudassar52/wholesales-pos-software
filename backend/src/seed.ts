import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcryptjs';

async function main() {
  const email = process.env.SUPER_ADMIN_EMAIL?.toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD;
  if (!email || !password || password.length < 10) {
    throw new Error('Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD (10+ characters) in .env');
  }
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  await prisma.user.upsert({
    where: { email },
    create: { email, name: 'Super Admin', role: 'super-admin', passwordHash: await bcrypt.hash(password, 12) },
    update: {},
  });
  await prisma.$disconnect();
  console.log(`Super admin ready: ${email}`);
}
main();
