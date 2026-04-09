/**
 * Singleton Prisma client instance
 * Ensures only one database connection is used throughout the application
 */

import { PrismaClient } from "@prisma/client";

let prismaInstance: PrismaClient;

function getPrisma(): PrismaClient {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient();
  }
  return prismaInstance;
}

// Ensure proper cleanup on app termination
if (process.env.NODE_ENV !== "production") {
  globalThis.prisma = getPrisma();
}

export const prisma = getPrisma();
export default prisma;
