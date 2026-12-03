/**
 * Unit tests for OrderedRecordsGrid/lib and the control class; files with a
 * @jest-environment jsdom docblock test the components and hooks.
 */
module.exports = {
    testEnvironment: "node",
    roots: ["<rootDir>/tests"],
    transform: {
        "^.+\.tsx?$": ["ts-jest", { tsconfig: "tsconfig.test.json" }],
    },
    collectCoverageFrom: ["OrderedRecordsGrid/**/*.{ts,tsx}", "!OrderedRecordsGrid/generated/**"],
};
