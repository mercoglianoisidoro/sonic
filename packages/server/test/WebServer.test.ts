import { expect } from 'chai';
import { WebServer } from '../src/WebServer.js';
import { SessionManager } from '../src/SessionManager.js';

describe('WebServer', () => {
  let webServer: WebServer;
  let sessionManager: SessionManager;

  beforeEach(() => {
    sessionManager = new SessionManager();
  });

  afterEach(() => {
    sessionManager.destroy();
  });

  describe('constructor', () => {
    it('should create web server with session manager', () => {
      webServer = new WebServer({ sessionManager });
      expect(webServer).to.be.instanceOf(WebServer);
    });

    it('should create web server with static path', () => {
      webServer = new WebServer({ 
        sessionManager,
        staticPath: '/public'
      });
      expect(webServer).to.be.instanceOf(WebServer);
    });
  });

  describe('socketServer', () => {
    it('should return Socket.IO server instance', () => {
      webServer = new WebServer({ sessionManager });
      const socketServer = webServer.socketServer;
      expect(socketServer).to.not.be.undefined;
      expect(socketServer).to.have.property('on');
    });
  });

  describe('listen', () => {
    it('should start server on specified port', (done) => {
      webServer = new WebServer({ sessionManager });
      webServer.listen(3003, 'localhost');
      
      // Give server time to start
      setTimeout(() => {
        done();
      }, 100);
    });

    it('should accept custom host', (done) => {
      webServer = new WebServer({ sessionManager });
      webServer.listen(3004, '127.0.0.1');
      
      setTimeout(() => {
        done();
      }, 100);
    });
  });
});
