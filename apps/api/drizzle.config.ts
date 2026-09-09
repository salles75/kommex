import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/database/schema.ts",
  out: "./src/database/migrations",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgresql://kommex:kommex@localhost:5432/kommex",
  },
  strict: true,
  verbose: true,
});
