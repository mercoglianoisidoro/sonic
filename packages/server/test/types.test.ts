import { expect } from 'chai';
import type {
  InferenceConfig,
  InitResponse,
  ContentType,
  AudioType,
  AudioMediaType,
  TextMediaType,
  AudioConfiguration,
  TextConfiguration,
  ToolConfiguration
} from '../src/types.js';

describe('Server Types', () => {
  describe('InferenceConfig', () => {
    it('should accept valid inference config', () => {
      const config: InferenceConfig = {
        maxTokens: 1024,
        topP: 0.9,
        temperature: 0.7
      };
      expect(config.maxTokens).to.equal(1024);
      expect(config.topP).to.equal(0.9);
      expect(config.temperature).to.equal(0.7);
    });
  });

  describe('InitResponse', () => {
    it('should accept success response', () => {
      const response: InitResponse = {
        success: true,
        sessionId: 'test-session'
      };
      expect(response.success).to.be.true;
      expect(response.sessionId).to.equal('test-session');
    });

    it('should accept error response', () => {
      const response: InitResponse = {
        success: false,
        error: 'Failed',
        reason: 'Connection timeout'
      };
      expect(response.success).to.be.false;
      expect(response.error).to.equal('Failed');
      expect(response.reason).to.equal('Connection timeout');
    });
  });

  describe('AudioConfiguration', () => {
    it('should accept valid audio config', () => {
      const config: AudioConfiguration = {
        audioType: 'SPEECH',
        mediaType: 'audio/lpcm',
        sampleRateHertz: 16000,
        sampleSizeBits: 16,
        channelCount: 1,
        encoding: 'base64',
        voiceId: 'tiffany'
      };
      expect(config.audioType).to.equal('SPEECH');
      expect(config.sampleRateHertz).to.equal(16000);
      expect(config.voiceId).to.equal('tiffany');
    });
  });

  describe('TextConfiguration', () => {
    it('should accept text/plain media type', () => {
      const config: TextConfiguration = {
        mediaType: 'text/plain'
      };
      expect(config.mediaType).to.equal('text/plain');
    });

    it('should accept application/json media type', () => {
      const config: TextConfiguration = {
        mediaType: 'application/json'
      };
      expect(config.mediaType).to.equal('application/json');
    });
  });

  describe('ToolConfiguration', () => {
    it('should accept valid tool config', () => {
      const config: ToolConfiguration = {
        toolUseId: 'tool-123',
        type: 'TEXT',
        textInputConfiguration: {
          mediaType: 'text/plain'
        }
      };
      expect(config.toolUseId).to.equal('tool-123');
      expect(config.type).to.equal('TEXT');
    });
  });
});
