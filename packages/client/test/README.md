# Client Package Tests

Tests for the `@sonic/client` package using Mocha and Chai.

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

- `AudioCapture.test.ts` - Tests for microphone audio capture
- `AudioPlayer.test.ts` - Tests for audio playback
- `AudioManager.test.ts` - Tests for unified audio management
- `SocketManager.test.ts` - Tests for Socket.IO communication

## Adding New Tests

Create new test files in the `test/` directory with the `.test.ts` extension.
They will be automatically discovered by Mocha.
