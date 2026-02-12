import { expect } from 'chai';
import { AudioPlayer } from '../src/AudioPlayer.js';

describe('AudioPlayer', () => {
  let player: AudioPlayer;

  beforeEach(() => {
    player = new AudioPlayer(24000);
  });

  describe('constructor', () => {
    it('should create instance with default sample rate', () => {
      const defaultPlayer = new AudioPlayer();
      expect(defaultPlayer).to.be.instanceOf(AudioPlayer);
    });

    it('should create instance with custom sample rate', () => {
      const customPlayer = new AudioPlayer(48000);
      expect(customPlayer).to.be.instanceOf(AudioPlayer);
    });
  });

  describe('addEventListener', () => {
    it('should register onAudioPlayed listener', () => {
      const callback = (samples: Float32Array) => {};
      expect(() => player.addEventListener('onAudioPlayed', callback)).to.not.throw();
    });

    it('should log error for unsupported event', () => {
      const callback = (samples: Float32Array) => {};
      expect(() => player.addEventListener('unsupported', callback)).to.not.throw();
    });
  });

  describe('stop', () => {
    it('should not throw when called without starting', () => {
      expect(() => player.stop()).to.not.throw();
    });
  });

  describe('bargeIn', () => {
    it('should not throw when called', () => {
      expect(() => player.bargeIn()).to.not.throw();
    });
  });

  describe('getSamples', () => {
    it('should return null when not initialized', () => {
      const samples = player.getSamples();
      expect(samples).to.be.null;
    });
  });

  describe('getVolume', () => {
    it('should return 0 when not initialized', () => {
      const volume = player.getVolume();
      expect(volume).to.equal(0);
    });
  });
});
