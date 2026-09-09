module.exports = {
  moduleFileExtensions: ["js", "json", "ts"],
  rootDir: ".",
  testRegex: ".*\\.spec\\.ts$",
  transform: {
    "^.+\\.(t|j)s$": ["ts-jest", { tsconfig: "tsconfig.spec.json" }],
  },
  testEnvironment: "node",
  testTimeout: 60000,
  collectCoverageFrom: ["src/**/*.ts", "!src/main.ts", "!src/database/schema.ts"],
};
