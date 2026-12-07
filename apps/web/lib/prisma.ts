import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as typeof globalThis & { visualBlissPrisma?: PrismaClient };

export const prisma = globalForPrisma.visualBlissPrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.visualBlissPrisma = prisma;
