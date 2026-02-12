import { expect } from 'chai';
import { AudioCapture } from '../src/AudioCapture.js';

describe('AudioCapture', () => {
  let capture: AudioCapture;

  beforeEach(() => {
    capture = new AudioCapture(16000);
  });

  describe('constructor', () => {
    it('should create instance with default sample rate', () => {
      const defaultCapture = new AudioCapture();
      expect(defaultCapture).to.be.instanceOf(AudioCapture);
    });

    it('should create instance with custom sample rate', () => {
      const customCapture = new AudioCapture(48000);
      expect(customCapture).to.be.instanceOf(AudioCapture);
    });
  });

  describe('toBase64', () => {
    it('should convert Int16Array to base64 string', () => {
      const pcmData = new Int16Array([100, 200, 300]);
      const base64 = capture.toBase64(pcmData);
      
      expect(base64).to.be.a('string');
      expect(base64.length).to.be.greaterThan(0);
    });

    it('should handle empty array', () => {
      const pcmData = new Int16Array([]);
      const base64 = capture.toBase64(pcmData);
      
      expect(base64).to.be.a('string');
    });
  });

  describe('stop', () => {
    it('should not throw when called without starting', () => {
      expect(() => capture.stop()).to.not.throw();
    });
  });
});
