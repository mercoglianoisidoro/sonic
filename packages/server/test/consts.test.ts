import { expect } from 'chai';
import {
  DefaultInferenceConfiguration,
  DefaultAudioInputConfiguration,
  DefaultAudioOutputConfiguration,
  DefaultTextConfiguration,
  DefaultSystemPrompt,
  DEFAULT_MODEL_ID,
  DEFAULT_REQUEST_TIMEOUT,
  DEFAULT_SESSION_TIMEOUT,
  DEFAULT_MAX_CONCURRENT_STREAMS,
  DEFAULT_MAX_QUEUE_SIZE,
  DEFAULT_CHUNKS_PER_BATCH,
  DEFAULT_TIMEZONE,
  DEFAULT_LOCALE
} from '../src/consts.js';

describe('Server Constants', () => {
  describe('DefaultInferenceConfiguration', () => {
    it('should have valid inference settings', () => {
      expect(DefaultInferenceConfiguration.maxTokens).to.equal(1024);
      expect(DefaultInferenceConfiguration.topP).to.equal(0.9);
      expect(DefaultInferenceConfiguration.temperature).to.equal(0.7);
    });
  });

  describe('DefaultAudioInputConfiguration', () => {
    it('should have valid audio input settings', () => {
      expect(DefaultAudioInputConfiguration.audioType).to.equal('SPEECH');
      expect(DefaultAudioInputConfiguration.mediaType).to.equal('audio/lpcm');
      expect(DefaultAudioInputConfiguration.sampleRateHertz).to.equal(16000);
      expect(DefaultAudioInputConfiguration.sampleSizeBits).to.equal(16);
      expect(DefaultAudioInputConfiguration.channelCount).to.equal(1);
      expect(DefaultAudioInputConfiguration.encoding).to.equal('base64');
    });
  });

  describe('DefaultAudioOutputConfiguration', () => {
    it('should have valid audio output settings', () => {
      expect(DefaultAudioOutputConfiguration.sampleRateHertz).to.equal(24000);
      expect(DefaultAudioOutputConfiguration.voiceId).to.equal('tiffany');
    });
  });

  describe('DefaultTextConfiguration', () => {
    it('should have text/plain media type', () => {
      expect(DefaultTextConfiguration.mediaType).to.equal('text/plain');
    });
  });

  describe('Model and Timeout Constants', () => {
    it('should have valid model ID', () => {
      expect(DEFAULT_MODEL_ID).to.equal('amazon.nova-sonic-v1:0');
    });

    it('should have valid timeout values', () => {
      expect(DEFAULT_REQUEST_TIMEOUT).to.equal(300000);
      expect(DEFAULT_SESSION_TIMEOUT).to.equal(300000);
    });

    it('should have valid concurrent streams limit', () => {
      expect(DEFAULT_MAX_CONCURRENT_STREAMS).to.equal(20);
    });
  });

  describe('Audio Queue Configuration', () => {
    it('should have valid queue settings', () => {
      expect(DEFAULT_MAX_QUEUE_SIZE).to.equal(200);
      expect(DEFAULT_CHUNKS_PER_BATCH).to.equal(5);
    });
  });

  describe('Locale Settings', () => {
    it('should have valid timezone and locale', () => {
      expect(DEFAULT_TIMEZONE).to.equal('Europe/Paris');
      expect(DEFAULT_LOCALE).to.equal('en-US');
    });
  });

  describe('DefaultSystemPrompt', () => {
    it('should be a non-empty string', () => {
      expect(DefaultSystemPrompt).to.be.a('string');
      expect(DefaultSystemPrompt.length).to.be.greaterThan(0);
    });
  });
});
