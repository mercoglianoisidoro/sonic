import { expect } from 'chai';
import { VoiceChatServer } from '../src/VoiceChatServer.js';
import { writeFileSync, mkdirSync, rmSync } from 'fs';
import { join } from 'path';

describe('VoiceChatServer', () => {
  const testConfigDir = '/tmp/sonic-test-server-config';
  let server: VoiceChatServer;

  beforeEach(() => {
    mkdirSync(testConfigDir, { recursive: true });
    writeFileSync(join(testConfigDir, 'config.json'), JSON.stringify({}));
    writeFileSync(join(testConfigDir, 'system-prompt.md'), 'Test prompt');
  });

  afterEach(() => {
    rmSync(testConfigDir, { recursive: true, force: true });
  });

  describe('constructor', () => {
    it('should create server with valid config', () => {
      server = new VoiceChatServer({
        configDir: testConfigDir,
        port: 3001
      });
      expect(server).to.be.instanceOf(VoiceChatServer);
    });

    it('should accept optional session timeout', () => {
      server = new VoiceChatServer({
        configDir: testConfigDir,
        port: 3001,
        sessionTimeout: 60000
      });
      expect(server).to.be.instanceOf(VoiceChatServer);
    });

    it('should accept optional static path', () => {
      server = new VoiceChatServer({
        configDir: testConfigDir,
        port: 3001,
        staticPath: '/public'
      });
      expect(server).to.be.instanceOf(VoiceChatServer);
    });

    it('should accept optional socket callbacks', () => {
      const callbacks = {
        onConnect: () => {},
        onDisconnect: () => {}
      };
      
      server = new VoiceChatServer({
        configDir: testConfigDir,
        port: 3001,
        socketCallbacks: callbacks
      });
      expect(server).to.be.instanceOf(VoiceChatServer);
    });
  });

  describe('start', () => {
    it('should start server without errors', () => {
      server = new VoiceChatServer({
        configDir: testConfigDir,
        port: 3002
      });
      
      expect(() => server.start()).to.not.throw();
    });
  });
});
