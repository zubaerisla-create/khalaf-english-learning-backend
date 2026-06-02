import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, SubscriptionPlanType } from '../src/database/prisma-client/client';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL missing');
}

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
});

const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('Seeding subscription plans...');

  const plans = [
    {
      id: 'free_plan',
      name: 'Free Plan',
      type: SubscriptionPlanType.FREE,
      monthlyPrice: 0,
      annualPrice: 0,
      maxClasses: 3,
      maxStudentsPerClass: 15,
      maxScheduledTasksInClass: 5,
      isActive: true,
    },
    {
      id: 'basic_plan',
      name: 'Basic Plan',
      type: SubscriptionPlanType.BASIC,
      monthlyPrice: 900, // $9.00
      annualPrice: 9000, // $90.00
      maxClasses: 10,
      maxStudentsPerClass: 40,
      maxScheduledTasksInClass: 15,
      isActive: true,
    },
    {
      id: 'pro_plan',
      name: 'Pro Plan',
      type: SubscriptionPlanType.PRO,
      monthlyPrice: 1900, // $19.00
      annualPrice: 19000, // $190.00
      maxClasses: 100,
      maxStudentsPerClass: 100,
      maxScheduledTasksInClass: 50,
      isActive: true,
    },
  ];

  for (const plan of plans) {
    await prisma.subscriptionPlan.upsert({
      where: { type: plan.type },
      update: {
        name: plan.name,
        monthlyPrice: plan.monthlyPrice,
        annualPrice: plan.annualPrice,
        maxClasses: plan.maxClasses,
        maxStudentsPerClass: plan.maxStudentsPerClass,
        maxScheduledTasksInClass: plan.maxScheduledTasksInClass,
        isActive: plan.isActive,
      },
      create: plan,
    });
    console.log(`✅ Upserted ${plan.type} plan`);
  }

  console.log('Seeding completed successfully!');
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed');
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
