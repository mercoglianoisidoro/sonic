# Shared Package Tests

Tests for the `@sonic/shared` package using Mocha and Chai.

## Setup

1. Install dependencies:
```bash
npm install --save-dev @types/chai @types/mocha chai mocha tsx
```

2. Update package.json with test scripts (see package.test.json for reference)

## Running Tests

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch
```

## Test Structure

- `types.test.ts` - Tests for TypeScript type definitions and interfaces

## Adding New Tests

Create new test files in the `test/` directory with the `.test.ts` extension.
They will be automatically discovered by Mocha.
