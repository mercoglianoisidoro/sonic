/**
 * AWS Nova Sonic Voice Chat Server
 * Uses @sonic/server VoiceChatServer for setup
 */
import { VoiceChatServer } from '@sonic/server';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const environment = process.env.NODE_ENV || 'development';
const port = parseInt(process.env.PORT || '3000');

console.log(`Starting server in ${environment} mode on port ${port}...`);

// Point to base config directory - client will specify which config to use
const server = new VoiceChatServer({
    configDir: path.join(__dirname, '../config/default'),
    port,
    sessionTimeout: 5 * 60 * 1000,
    socketCallbacks: {
        onConnect: (socketId) => console.log('Client connected:', socketId),
        onDisconnect: (socketId) => console.log('Client disconnected:', socketId),
        onInitialize: (socketId) => console.log('Initializing connection for:', socketId),
        onError: (error, socketId) => console.error(`Error for ${socketId}:`, error)
    },
    storagePath: path.join(__dirname, '../data/history.json')
});

server.start();
