/**
 * VoiceChatServer - Main server orchestrator
 * 
 * Coordinates all server modules:
 * - WebServer for HTTP/Socket.IO
 * - SessionManager for agent lifecycle
 * - SocketHandler for voice chat events
 */
import { SessionManager } from './SessionManager.js';
import { SonicConfig } from './SonicConfig.js';
import { SocketHandler, SocketHandlerCallbacks } from './SocketHandler.js';
import { WebServer } from './WebServer.js';

export interface VoiceChatServerConfig {
    configDir: string;
    port: number;
    sessionTimeout?: number;
    staticPath?: string;
    socketCallbacks?: SocketHandlerCallbacks;
    storagePath?: string;
}

export class VoiceChatServer {
    private sessionManager: SessionManager;
    private socketHandler: SocketHandler;
    private webServer: WebServer;
    private sonicConfig: SonicConfig;

    /**
     * Creates a VoiceChatServer instance
     * @param config - Server configuration including configDir, port, and optional callbacks
     */
    constructor(private config: VoiceChatServerConfig) {
        this.sonicConfig = new SonicConfig(config.configDir);
        this.sessionManager = new SessionManager(config.sessionTimeout, config.storagePath);
        this.socketHandler = new SocketHandler(
            this.sessionManager,
            this.sonicConfig,
            config.socketCallbacks
        );
        this.webServer = new WebServer({
            sessionManager: this.sessionManager,
            staticPath: config.staticPath
        });
        this.setupSocketHandlers();
    }

    /**
     * Setup Socket.IO connection handling
     * @private
     */
    private setupSocketHandlers(): void {
        this.webServer.socketServer.on('connection', (socket) => {
            this.socketHandler.setupSocket(socket);
        });
    }

    /**
     * Start the voice chat server
     * Begins listening on the configured port
     */
    start(): void {
        this.webServer.listen(this.config.port);
    }
}
