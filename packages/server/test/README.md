# Server Package Tests

Tests for the `@sonic/server` package using Mocha and Chai.

## Setup

Install dependencies:
```bash
npm install --save-dev @types/chai @types/mocha chai mocha tsx
```

## Running Tests

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch
```

## Test Structure

- `types.test.ts` - Tests for TypeScript type definitions
- `consts.test.ts` - Tests for server constants and configurations
- `tools/ToolInterface.test.ts` - Tests for tool interface contracts
- `tools/DateTimeTool.test.ts` - Tests for DateTimeTool implementation

## Adding New Tests

Create new test files in the `test/` directory with the `.test.ts` extension.
They will be automatically discovered by Mocha.
