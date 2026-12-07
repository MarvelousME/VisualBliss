import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../apps/web/lib/credentials";

const prisma = new PrismaClient();

async function seed() {
  const adminEmail = process.env.VISUALBLISS_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.VISUALBLISS_ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword || adminPassword.length < 16) {
    throw new Error("VISUALBLISS_ADMIN_EMAIL and a 16+ character VISUALBLISS_ADMIN_PASSWORD are required");
  }
  const demoTenant = await prisma.tenant.upsert({
    where: { slug: "demo" },
    update: { name: "VisualBliss Demo" },
    create: { name: "VisualBliss Demo", slug: "demo" }
  });
  await prisma.tenant.upsert({
    where: { slug: "wordpress" },
    update: { name: "WordPress Integration" },
    create: { name: "WordPress Integration", slug: "wordpress" }
  });
  const passwordHash = hashPassword(adminPassword);
  await prisma.user.upsert({
    where: { email: adminEmail },
    update: { tenantId: demoTenant.id, role: "ADMIN", passwordHash },
    create: { tenantId: demoTenant.id, email: adminEmail, passwordHash, role: "ADMIN" }
  });
}

seed()
  .then(() => console.log("VisualBliss tenants and administrator seeded"))
  .catch((error: unknown) => {
    console.error("VisualBliss seed failed", error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
