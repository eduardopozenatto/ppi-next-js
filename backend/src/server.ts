import app from './app';
import { env } from './config/env';
import { prisma } from './config/database';
import { closeLoanStreams } from './services/loan-notifications';
import { startCatalogNotifications } from './services/catalog-notifications';

const stopCatalogNotifications = startCatalogNotifications();

const server = app.listen(env.PORT, () => {
  console.log('');
  console.log('🚀 LabControl API');
  console.log(`   URL:         http://localhost:${env.PORT}`);
  console.log(`   Environment: ${env.NODE_ENV}`);
  console.log(`   CORS origin: ${env.CORS_ORIGIN}`);
  console.log('');
});

const shutdownTimeoutMs = 10_000;
let stopping = false;

function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`\n${signal} received. Shutting down gracefully...`);

  const deadline = setTimeout(() => {
    console.error('Shutdown deadline exceeded.');
    server.closeAllConnections();
    process.exit(1);
  }, shutdownTimeoutMs);
  deadline.unref();

  server.close(async error => {
    try {
      await stopCatalogNotifications();
      await prisma.$disconnect();
      if (error) throw error;
      console.log('Server and database connections closed.');
    } catch (shutdownError) {
      console.error('Failed to shut down the API:', shutdownError instanceof Error ? shutdownError.name : 'Error');
      process.exitCode = 1;
    } finally {
      clearTimeout(deadline);
    }
  });
  closeLoanStreams();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
