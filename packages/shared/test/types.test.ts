import { expect } from 'chai';
import type {
  InitResponse,
  SocketManagerHandlers,
  AudioManagerHandlers
} from '../src/types.js';

describe('Shared Types', () => {
  describe('InitResponse', () => {
    it('should accept valid success response', () => {
      const response: InitResponse = {
        success: true,
        sessionId: 'test-session-id'
      };
      expect(response.success).to.be.true;
      expect(response.sessionId).to.equal('test-session-id');
    });

    it('should accept valid error response', () => {
      const response: InitResponse = {
        success: false,
        error: 'Connection failed'
      };
      expect(response.success).to.be.false;
      expect(response.error).to.equal('Connection failed');
    });

    it('should accept minimal response', () => {
      const response: InitResponse = {
        success: true
      };
      expect(response.success).to.be.true;
      expect(response.sessionId).to.be.undefined;
      expect(response.error).to.be.undefined;
    });
  });

  describe('SocketManagerHandlers', () => {
    it('should accept empty handlers object', () => {
      const handlers: SocketManagerHandlers = {};
      expect(handlers).to.be.an('object');
    });

    it('should accept all handler functions', () => {
      const handlers: SocketManagerHandlers = {
        onConnect: () => {},
        onDisconnect: () => {},
        onTextOutput: (text: string) => {},
        onAudioOutput: (base64Audio: string) => {},
        onContentStart: (data) => {},
        onContentEnd: (data) => {},
        onError: (message: string) => {},
        onStreamComplete: () => {},
        onSessionClosed: () => {},
        onSessionEnded: (data) => {}
      };
      expect(handlers.onConnect).to.be.a('function');
      expect(handlers.onDisconnect).to.be.a('function');
      expect(handlers.onTextOutput).to.be.a('function');
    });

    it('should accept partial handlers', () => {
      const handlers: SocketManagerHandlers = {
        onConnect: () => {},
        onError: (message: string) => {}
      };
      expect(handlers.onConnect).to.be.a('function');
      expect(handlers.onError).to.be.a('function');
      expect(handlers.onDisconnect).to.be.undefined;
    });
  });

  describe('AudioManagerHandlers', () => {
    it('should accept empty handlers object', () => {
      const handlers: AudioManagerHandlers = {};
      expect(handlers).to.be.an('object');
    });

    it('should accept all handler functions', () => {
      const handlers: AudioManagerHandlers = {
        onAudioData: (base64Audio: string) => {},
        onRecordingStart: () => {},
        onRecordingStop: () => {},
        onError: (message: string) => {}
      };
      expect(handlers.onAudioData).to.be.a('function');
      expect(handlers.onRecordingStart).to.be.a('function');
      expect(handlers.onRecordingStop).to.be.a('function');
      expect(handlers.onError).to.be.a('function');
    });

    it('should accept partial handlers', () => {
      const handlers: AudioManagerHandlers = {
        onAudioData: (base64Audio: string) => {},
        onError: (message: string) => {}
      };
      expect(handlers.onAudioData).to.be.a('function');
      expect(handlers.onError).to.be.a('function');
      expect(handlers.onRecordingStart).to.be.undefined;
    });
  });
});
