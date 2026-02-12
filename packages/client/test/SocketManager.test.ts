import { expect } from 'chai';
import { SocketManager } from '../src/SocketManager.js';

describe('SocketManager', () => {
  let manager: SocketManager;
  let mockSocket: any;
  let handlers: any;

  beforeEach(() => {
    const eventHandlers: any = {};
    
    mockSocket = {
      on: (event: string, handler: Function) => {
        eventHandlers[event] = handler;
      },
      emit: () => {},
      connected: true,
      _eventHandlers: eventHandlers
    };

    handlers = {
      onConnect: () => {},
      onDisconnect: () => {},
      onTextOutput: () => {},
      onAudioOutput: () => {},
      onContentStart: () => {},
      onContentEnd: () => {},
      onError: () => {},
      onStreamComplete: () => {},
      onSessionClosed: () => {},
      onSessionEnded: () => {}
    };

    manager = new SocketManager(mockSocket, handlers);
  });

  describe('constructor', () => {
    it('should create instance with socket and handlers', () => {
      expect(manager).to.be.instanceOf(SocketManager);
    });

    it('should register socket event listeners', () => {
      expect(mockSocket._eventHandlers).to.have.property('connect');
      expect(mockSocket._eventHandlers).to.have.property('disconnect');
      expect(mockSocket._eventHandlers).to.have.property('textOutput');
      expect(mockSocket._eventHandlers).to.have.property('audioOutput');
    });
  });

  describe('connected', () => {
    it('should return socket connection status', () => {
      expect(manager.connected).to.be.true;
    });

    it('should return false when disconnected', () => {
      mockSocket.connected = false;
      expect(manager.connected).to.be.false;
    });
  });

  describe('initializeConnection', () => {
    it('should emit initializeConnection event without config', (done) => {
      mockSocket.emit = (event: string, callback: Function) => {
        expect(event).to.equal('initializeConnection');
        callback({ success: true, sessionId: 'test-123' });
      };

      manager.initializeConnection((response) => {
        expect(response.success).to.be.true;
        expect(response.sessionId).to.equal('test-123');
        done();
      });
    });

    it('should emit initializeConnection event with config', (done) => {
      mockSocket.emit = (event: string, config: string, callback: Function) => {
        expect(event).to.equal('initializeConnection');
        expect(config).to.equal('production');
        callback({ success: true, sessionId: 'test-456' });
      };

      manager.initializeConnection((response) => {
        expect(response.success).to.be.true;
        done();
      }, 'production');
    });

    it('should timeout if no response', (done) => {
      mockSocket.emit = () => {}; // No callback

      manager.initializeConnection((response) => {
        expect(response.success).to.be.false;
        expect(response.error).to.equal('Timeout');
        done();
      }, undefined, 100);
    });
  });

  describe('sendAudioInput', () => {
    it('should emit audioInput event', () => {
      let emittedData: string | null = null;
      mockSocket.emit = (event: string, data: string) => {
        if (event === 'audioInput') {
          emittedData = data;
        }
      };

      manager.sendAudioInput('base64data');
      expect(emittedData).to.equal('base64data');
    });
  });

  describe('stopAudio', () => {
    it('should emit stopAudio event', () => {
      let stopEmitted = false;
      mockSocket.emit = (event: string) => {
        if (event === 'stopAudio') {
          stopEmitted = true;
        }
      };

      manager.stopAudio();
      expect(stopEmitted).to.be.true;
    });
  });

  describe('event handlers', () => {
    it('should call onConnect handler', () => {
      let connectCalled = false;
      handlers.onConnect = () => { connectCalled = true; };
      manager = new SocketManager(mockSocket, handlers);

      mockSocket._eventHandlers.connect();
      expect(connectCalled).to.be.true;
    });

    it('should call onDisconnect handler', () => {
      let disconnectCalled = false;
      handlers.onDisconnect = () => { disconnectCalled = true; };
      manager = new SocketManager(mockSocket, handlers);

      mockSocket._eventHandlers.disconnect();
      expect(disconnectCalled).to.be.true;
    });

    it('should call onTextOutput handler', () => {
      let textReceived: string | null = null;
      handlers.onTextOutput = (text: string) => { textReceived = text; };
      manager = new SocketManager(mockSocket, handlers);

      mockSocket._eventHandlers.textOutput({ content: 'Hello' });
      expect(textReceived).to.equal('Hello');
    });

    it('should call onAudioOutput handler', () => {
      let audioReceived: string | null = null;
      handlers.onAudioOutput = (audio: string) => { audioReceived = audio; };
      manager = new SocketManager(mockSocket, handlers);

      mockSocket._eventHandlers.audioOutput({ content: 'audiodata' });
      expect(audioReceived).to.equal('audiodata');
    });

    it('should call onError handler', () => {
      let errorReceived: string | null = null;
      handlers.onError = (message: string) => { errorReceived = message; };
      manager = new SocketManager(mockSocket, handlers);

      mockSocket._eventHandlers.error({ message: 'Error occurred' });
      expect(errorReceived).to.equal('Error occurred');
    });
  });
});
