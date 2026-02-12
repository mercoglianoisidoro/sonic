import { expect } from 'chai';
import { AudioManager } from '../src/AudioManager.js';

describe('AudioManager', () => {
  let manager: AudioManager;
  let handlers: any;

  beforeEach(() => {
    handlers = {
      onAudioData: () => {},
      onRecordingStart: () => {},
      onRecordingStop: () => {},
      onError: () => {}
    };
    manager = new AudioManager(handlers);
  });

  describe('constructor', () => {
    it('should create instance with handlers', () => {
      expect(manager).to.be.instanceOf(AudioManager);
    });

    it('should create instance without handlers', () => {
      const noHandlerManager = new AudioManager();
      expect(noHandlerManager).to.be.instanceOf(AudioManager);
    });

    it('should initialize isRecording to false', () => {
      expect(manager.isRecording).to.be.false;
    });
  });

  describe('stop', () => {
    it('should set isRecording to false', () => {
      manager.isRecording = true;
      manager.stop();
      expect(manager.isRecording).to.be.false;
    });

    it('should call onRecordingStop handler', () => {
      let stopCalled = false;
      handlers.onRecordingStop = () => { stopCalled = true; };
      manager = new AudioManager(handlers);
      
      manager.stop();
      expect(stopCalled).to.be.true;
    });
  });

  describe('convertToBase64', () => {
    it('should convert ArrayBuffer to base64', () => {
      const buffer = new ArrayBuffer(8);
      const base64 = manager.convertToBase64(buffer);
      
      expect(base64).to.be.a('string');
    });
  });

  describe('setAudioMessageHandler', () => {
    it('should set legacy audio message handler', () => {
      const handler = (event: MessageEvent) => {};
      expect(() => manager.setAudioMessageHandler(handler)).to.not.throw();
    });
  });
});
