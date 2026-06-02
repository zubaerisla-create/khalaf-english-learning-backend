import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/database/prisma-client/client';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL missing');

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
});

const prisma = new PrismaClient({ adapter });

async function main() {
  const users = await prisma.user.findMany({
    include: {
      taughtClasses: true,
      enrolledClasses: true,
    },
  });

  console.log('--- Users ---');
  for (const user of users) {
    console.log(`User: ${user.firstName} ${user.lastName} (${user.email}) - Role: ${user.role}`);
    if (user.taughtClasses.length > 0) {
      console.log(`  Taught classes: ${user.taughtClasses.map(c => c.name).join(', ')}`);
    }
    if (user.enrolledClasses.length > 0) {
      console.log(`  Enrolled classes: ${user.enrolledClasses.map(c => c.name).join(', ')}`);
    }
  }

  const classes = await prisma.class.findMany({
    include: {
      students: true,
    },
  });

  console.log('\n--- Classes ---');
  for (const c of classes) {
    console.log(`Class: ${c.name} (ID: ${c.id}) - Teacher ID: ${c.teacherId}`);
    console.log(`  Students: ${c.students.map(s => `${s.firstName} ${s.lastName} (${s.id})`).join(', ')}`);
  }
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
