/**
 * WebServer - Express server setup and configuration
 * 
 * Features:
 * - Static file serving
 * - Health check endpoint
 * - Graceful shutdown handling
 */
import express from 'express';
import http from 'http';
import { Server as SocketIo } from 'socket.io';
import { SessionManager } from './SessionManager.js';

export interface WebServerConfig {
    staticPath?: string;
    sessionManager: SessionManager;
}

export class WebServer {
    private app: express.Application;
    private server: http.Server;
    private io: SocketIo;

    /**
     * Creates a WebServer instance
     * @param config - Configuration including sessionManager and optional staticPath
     */
    constructor(private config: WebServerConfig) {
        this.app = express();
        this.server = http.createServer(this.app);
        this.io = new SocketIo(this.server, {
            cors: {
                origin: '*',
                methods: ['GET', 'POST']
            }
        });
        this.setupRoutes();
        this.setupShutdownHandlers();
    }

    /**
     * Setup Express routes and middleware
     * @private
     */
    private setupRoutes(): void {
        if (this.config.staticPath) {
            this.app.use(express.static(this.config.staticPath));
        }

        this.app.get('/health', (_req, res) => {
            const stats = this.config.sessionManager.getStats();
            const consistency = this.config.sessionManager.validateConsistency();
            
            res.json({ 
                status: consistency.valid ? 'ok' : 'warning',
                activeAgents: this.config.sessionManager.activeCount,
                sessions: stats,
                consistency: {
                    valid: consistency.valid,
                    issues: consistency.issues
                },
                timestamp: new Date().toISOString() 
            });
        });

        this.app.get('/debug/sessions', (_req, res) => {
            const stats = this.config.sessionManager.getStats();
            const consistency = this.config.sessionManager.validateConsistency();
            
            res.json({
                stats,
                consistency,
                timestamp: new Date().toISOString()
            });
        });
    }

    /**
     * Setup graceful shutdown handlers
     * @private
     */
    private setupShutdownHandlers(): void {
        process.on('SIGINT', async () => {
            console.log('Shutting down...');
            await this.shutdown();
            process.exit(0);
        });
    }

    /**
     * Get Socket.IO server instance for connection handling
     * @returns Socket.IO server instance
     */
    get socketServer(): SocketIo {
        return this.io;
    }

    /**
     * Start the web server on specified port
     * @param port - Port number to listen on
     * @param host - Host to bind to (default: 0.0.0.0 for all interfaces)
     */
    listen(port: number, host: string = '0.0.0.0'): void {
        this.server.listen(port, host, () => {
            console.log(`Server listening on ${host}:${port}`);
            console.log(`Open http://localhost:${port} in your browser`);
            if (host === '0.0.0.0') {
                console.log(`Also accessible at http://192.168.1.149:${port}`);
            }
        });
    }

    /**
     * Gracefully shutdown server and cleanup resources
     * @private
     */
    private async shutdown(): Promise<void> {
        await new Promise<void>(resolve => this.io.close(() => resolve()));
        await this.config.sessionManager.destroy();
        await new Promise<void>(resolve => this.server.close(() => resolve()));
    }
}
