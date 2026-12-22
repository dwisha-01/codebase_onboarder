type Level = 'debug' | 'info' | 'warn' | 'error';
const order: Level[] = ['debug', 'info', 'warn', 'error'];
const threshold = (process.env.LOG_LEVEL as Level | undefined) ?? 'info';

function log(level: Level, message: string): void {
  if (order.indexOf(level) >= order.indexOf(threshold)) {
    console.log(`${new Date().toISOString()} ${level.toUpperCase()} ${message}`);
  }
}

export const logger = {
  debug: (message: string) => log('debug', message),
  info: (message: string) => log('info', message),
  warn: (message: string) => log('warn', message),
  error: (message: string) => log('error', message),
};
