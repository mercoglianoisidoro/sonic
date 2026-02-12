import { expect } from 'chai';
import { SessionManager } from '../src/SessionManager.js';
import { SonicAgent } from '../src/SonicAgent.js';

describe('SessionManager', () => {
  let manager: SessionManager;
  let mockAgent: any;
  let mockSocket: any;

  beforeEach(() => {
    manager = new SessionManager(1000); // 1 second timeout for testing
    
    mockAgent = {
      stop: async () => {},
      isActive: () => true,
      active: false
    };
    
    mockSocket = {
      id: 'socket-123',
      emit: () => {},
      disconnect: () => {},
      connected: true
    };
  });

  afterEach(() => {
    manager.destroy();
  });

  describe('createSession', () => {
    it('should create new session', () => {
      manager.createSession('session-1', mockAgent, mockSocket);
      const session = manager.getSession('session-1');
      expect(session).to.not.be.undefined;
    });

    it('should store session with correct data', () => {
      manager.createSession('session-1', mockAgent, mockSocket);
      const session = manager.getSession('session-1');
      
      expect(session).to.not.be.undefined;
      expect(session?.socketId).to.equal('session-1');
    });
  });

  describe('getSession', () => {
    it('should return session if exists', () => {
      manager.createSession('session-1', mockAgent, mockSocket);
      const session = manager.getSession('session-1');
      expect(session).to.not.be.undefined;
    });

    it('should return undefined if session does not exist', () => {
      const session = manager.getSession('non-existent');
      expect(session).to.be.undefined;
    });
  });

  describe('getAgent', () => {
    it('should return agent for existing session', () => {
      manager.createSession('session-1', mockAgent, mockSocket);
      const agent = manager.getAgent('session-1');
      expect(agent).to.equal(mockAgent);
    });

    it('should return undefined for non-existent session', () => {
      const agent = manager.getAgent('non-existent');
      expect(agent).to.be.undefined;
    });
  });

  describe('updateActivity', () => {
    it('should update last activity timestamp', (done) => {
      manager.createSession('session-1', mockAgent, mockSocket);
      const before = manager.getSession('session-1')?.lastActivity;
      
      setTimeout(() => {
        manager.updateActivity('session-1');
        const after = manager.getSession('session-1')?.lastActivity;
        expect(after).to.be.greaterThan(before!);
        done();
      }, 10);
    });

    it('should not throw for non-existent session', () => {
      expect(() => manager.updateActivity('non-existent')).to.not.throw();
    });
  });

  describe('removeSession', () => {
    it('should remove existing session', async () => {
      manager.createSession('session-1', mockAgent, mockSocket);
      await manager.removeSession('session-1');
      expect(manager.getSession('session-1')).to.be.undefined;
    });

    it('should call agent.stop when removing', async () => {
      let stopCalled = false;
      mockAgent.stop = async () => { stopCalled = true; };
      mockAgent.active = true;
      
      manager.createSession('session-1', mockAgent, mockSocket);
      await manager.removeSession('session-1');
      expect(stopCalled).to.be.true;
    });
  });

  describe('addToHistory', () => {
    it('should add message to conversation history', () => {
      manager.createSession('session-1', mockAgent, mockSocket);
      manager.addToHistory('session-1', 'user', 'Hello');
      
      const history = manager.getHistory('session-1');
      expect(history).to.have.lengthOf(1);
      expect(history[0].role).to.equal('user');
      expect(history[0].text).to.equal('Hello');
    });

    it('should not throw for non-existent session', () => {
      expect(() => manager.addToHistory('non-existent', 'user', 'Test')).to.not.throw();
    });
  });

  describe('getHistory', () => {
    it('should return conversation history', () => {
      manager.createSession('session-1', mockAgent, mockSocket);
      manager.addToHistory('session-1', 'user', 'Hello');
      manager.addToHistory('session-1', 'assistant', 'Hi');
      
      const history = manager.getHistory('session-1');
      expect(history).to.have.lengthOf(2);
    });

    it('should return empty array for non-existent session', () => {
      const history = manager.getHistory('non-existent');
      expect(history).to.be.an('array').that.is.empty;
    });
  });

  describe('activeCount', () => {
    it('should return correct count', () => {
      expect(manager.activeCount).to.equal(0);
      
      manager.createSession('session-1', mockAgent, mockSocket);
      expect(manager.activeCount).to.equal(1);
      
      manager.createSession('session-2', mockAgent, { ...mockSocket, id: 'socket-456' });
      expect(manager.activeCount).to.equal(2);
    });
  });
});
