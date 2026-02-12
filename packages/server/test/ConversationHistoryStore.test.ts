import { expect } from 'chai';
import { ConversationHistoryStore, ConversationMessage } from '../src/ConversationHistoryStore.js';

describe('ConversationHistoryStore', () => {
  let store: ConversationHistoryStore;

  beforeEach(() => {
    store = new ConversationHistoryStore();
  });

  afterEach(() => {
    store.destroy();
  });

  describe('save', () => {
    it('should save session with messages', () => {
      const messages: ConversationMessage[] = [
        { role: 'USER', content: 'Hello', timestamp: Date.now() }
      ];
      store.save('session-1', messages);
      
      const loaded = store.load('session-1');
      expect(loaded).to.deep.equal(messages);
    });

    it('should update existing session', () => {
      const messages1: ConversationMessage[] = [
        { role: 'USER', content: 'Hello', timestamp: Date.now() }
      ];
      const messages2: ConversationMessage[] = [
        { role: 'USER', content: 'Hello', timestamp: Date.now() },
        { role: 'ASSISTANT', content: 'Hi', timestamp: Date.now() }
      ];

      store.save('session-1', messages1);
      store.save('session-1', messages2);
      
      const loaded = store.load('session-1');
      expect(loaded).to.have.lengthOf(2);
    });
  });

  describe('load', () => {
    it('should return null for non-existent session', () => {
      const loaded = store.load('non-existent');
      expect(loaded).to.be.null;
    });

    it('should load saved session', () => {
      const messages: ConversationMessage[] = [
        { role: 'USER', content: 'Test', timestamp: Date.now() }
      ];
      store.save('session-1', messages);
      
      const loaded = store.load('session-1');
      expect(loaded).to.not.be.null;
      expect(loaded).to.have.lengthOf(1);
    });
  });

  describe('delete', () => {
    it('should delete existing session', () => {
      const messages: ConversationMessage[] = [
        { role: 'USER', content: 'Test', timestamp: Date.now() }
      ];
      store.save('session-1', messages);
      
      store.delete('session-1');
      expect(store.load('session-1')).to.be.null;
    });

    it('should not throw for non-existent session', () => {
      expect(() => store.delete('non-existent')).to.not.throw();
    });
  });

  describe('addMessage', () => {
    it('should add message to existing session', () => {
      const messages: ConversationMessage[] = [
        { role: 'USER', content: 'Test', timestamp: Date.now() }
      ];
      store.save('session-1', messages);
      
      const newMessage: ConversationMessage = {
        role: 'ASSISTANT',
        content: 'Response',
        timestamp: Date.now()
      };
      store.addMessage('session-1', newMessage);
      
      const loaded = store.load('session-1');
      expect(loaded).to.have.lengthOf(2);
    });

    it('should not throw for non-existent session', () => {
      const message: ConversationMessage = {
        role: 'USER',
        content: 'Test',
        timestamp: Date.now()
      };
      expect(() => store.addMessage('non-existent', message)).to.not.throw();
    });
  });

  describe('cleanup', () => {
    it('should not throw when called', () => {
      const messages: ConversationMessage[] = [
        { role: 'USER', content: 'Test', timestamp: Date.now() }
      ];
      store.save('session-1', messages);
      
      expect(() => store.cleanup()).to.not.throw();
    });
  });

  describe('getStats', () => {
    it('should return correct statistics', () => {
      const messages: ConversationMessage[] = [
        { role: 'USER', content: 'Test', timestamp: Date.now() }
      ];
      store.save('session-1', messages);
      store.save('session-2', messages);
      
      const stats = store.getStats();
      expect(stats.totalSessions).to.equal(2);
      expect(stats.totalMessages).to.equal(2);
    });

    it('should return zero when no sessions', () => {
      const stats = store.getStats();
      expect(stats.totalSessions).to.equal(0);
      expect(stats.totalMessages).to.equal(0);
    });
  });
});
