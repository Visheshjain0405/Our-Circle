const http = require('http');
const app = require('./app');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/database');
const { initSocket, closeSocket } = require('./socket');
const { cleanupService } = require('./services/cleanup.service');

const startServer = async () => {
  try {
    await connectDB();

    // Start background storage cleanup scheduler after database connection is ready
    cleanupService.startScheduler();

    // Create unified HTTP server combining Express and Socket.IO
    const httpServer = http.createServer(app);

    // Initialize Socket.IO on the HTTP server
    initSocket(httpServer);

    httpServer.listen(env.PORT, () => {
      console.log(`Our Circle API server running on port ${env.PORT} [${env.NODE_ENV}]`);
      console.log(`Socket.IO initialized and ready on port ${env.PORT}`);
    });

    const shutdown = async (signal) => {
      console.log(`\nReceived ${signal}. Shutting down gracefully...`);
      cleanupService.stopScheduler();
      await closeSocket();
      httpServer.close(async () => {
        await disconnectDB();
        console.log('Server process terminated.');
        process.exit(0);
      });
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (error) {
    console.error('Fatal error starting server:', error.message);
    process.exit(1);
  }
};

startServer();
