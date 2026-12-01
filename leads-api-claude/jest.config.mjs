import nextJest from "next/jest.js";

// next/jest wires up SWC (TypeScript), env loading and Next.js defaults.
const createJestConfig = nextJest({ dir: "./" });

export default createJestConfig({
  testEnvironment: "node",
  testMatch: ["<rootDir>/tests/**/*.test.ts"],
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/$1" },
  resetMocks: true,
  restoreMocks: true,
  collectCoverageFrom: ["lib/**/*.ts", "app/api/**/*.ts"],
});
