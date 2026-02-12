# Intro

## Goal of the project

The application goal is to provide a voice chatbot based on AWS Nova Sonic: this enables implementation of a voice AI agent able to use tools.

## Architecture

This is a monorepo using npm workspaces with three layers:

### 1. Reusable Libraries (`packages/`)
Core functionalities packaged as workspace dependencies:
- `@sonic/client` - Browser-side audio capture/playback and Socket.IO client
- `@sonic/server` - AWS Bedrock integration, session management, Socket.IO server
- `@sonic/shared` - Shared TypeScript types and interfaces

These packages are reusable, modular, and framework-agnostic.

### 2. Client Application (`ionic-sonic-client/`)
Ionic/Angular application that consumes `@sonic/client`:
- Thin wrapper around `@sonic/client` package
- Provides UI components and user interaction
- Implements state management and recovery logic

### 3. Server Application (`sonic-server/`)
Node.js server that consumes `@sonic/server`:
- Thin wrapper around `@sonic/server` package
- Configures AWS credentials and model settings
- Handles Socket.IO connections and session lifecycle

The final application consists of:
- **Frontend**: `ionic-sonic-client` (Ionic app)
- **Backend**: `sonic-server` (Node.js server)
- **Communication**: Socket.IO over WebSocket


## Critical Requirement

- The application has to be resilient and able to recover a discussion from any type of error