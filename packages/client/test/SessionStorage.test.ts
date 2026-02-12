import { describe, it, beforeEach, afterEach } from 'mocha';
import { expect } from 'chai';
import { SessionStorage } from '../src/SessionStorage.js';

describe('SessionStorage', () => {
  let storage: SessionStorage;
  const testKey = 'testSessionId';

  beforeEach(() => {
    storage = new SessionStorage(testKey);
    // Clear localStorage before each test
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe('constructor', () => {
    it('should use default key when not provided', () => {
      const defaultStorage = new SessionStorage();
      defaultStorage.setSessionId('test123');
      expect(localStorage.getItem('sonicSessionId')).to.equal('test123');
    });

    it('should use custom key when provided', () => {
      storage.setSessionId('test123');
      expect(localStorage.getItem(testKey)).to.equal('test123');
    });
  });

  describe('setSessionId', () => {
    it('should store session ID in localStorage', () => {
      storage.setSessionId('abc123');
      expect(localStorage.getItem(testKey)).to.equal('abc123');
    });

    it('should overwrite existing session ID', () => {
      storage.setSessionId('first');
      storage.setSessionId('second');
      expect(localStorage.getItem(testKey)).to.equal('second');
    });
  });

  describe('getSessionId', () => {
    it('should return null when no session ID stored', () => {
      expect(storage.getSessionId()).to.be.null;
    });

    it('should return stored session ID', () => {
      localStorage.setItem(testKey, 'xyz789');
      expect(storage.getSessionId()).to.equal('xyz789');
    });
  });

  describe('clearSession', () => {
    it('should remove session ID from localStorage', () => {
      storage.setSessionId('test123');
      storage.clearSession();
      expect(localStorage.getItem(testKey)).to.be.null;
    });

    it('should not throw when clearing non-existent session', () => {
      expect(() => storage.clearSession()).to.not.throw();
    });
  });

  describe('hasActiveSession', () => {
    it('should return false when no session stored', () => {
      expect(storage.hasActiveSession()).to.be.false;
    });

    it('should return true when session stored', () => {
      storage.setSessionId('test123');
      expect(storage.hasActiveSession()).to.be.true;
    });

    it('should return false after clearing session', () => {
      storage.setSessionId('test123');
      storage.clearSession();
      expect(storage.hasActiveSession()).to.be.false;
    });
  });

  describe('multiple instances', () => {
    it('should share data when using same key', () => {
      const storage1 = new SessionStorage('shared');
      const storage2 = new SessionStorage('shared');
      
      storage1.setSessionId('test123');
      expect(storage2.getSessionId()).to.equal('test123');
    });

    it('should isolate data when using different keys', () => {
      const storage1 = new SessionStorage('key1');
      const storage2 = new SessionStorage('key2');
      
      storage1.setSessionId('value1');
      storage2.setSessionId('value2');
      
      expect(storage1.getSessionId()).to.equal('value1');
      expect(storage2.getSessionId()).to.equal('value2');
    });
  });
});
