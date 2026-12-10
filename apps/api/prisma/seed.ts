import { PrismaClient } from "@prisma/client";
import { seedDemo } from "../src/demo/demo-data";

const prisma = new PrismaClient();
seedDemo(prisma, { reset: process.argv.includes("--reset") })
  .then(() => console.log("Seeded demo workspace (login: demo@taskflow.dev / demo-password)"))
  .finally(() => prisma.$disconnect());
