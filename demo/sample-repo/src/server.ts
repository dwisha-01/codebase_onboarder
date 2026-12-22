import { createApp } from './app.js';
import { logger } from './utils/logger.js';

const port = Number(process.env.PORT ?? 3000);

createApp().listen(port, () => {
  logger.info(`notes api listening on port ${port}`);
});
