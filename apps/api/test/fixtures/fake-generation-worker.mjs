// Test worker speaking the generation-worker protocol without a model.
// The last message's content decides the behaviour: HANG never answers, CRASH exits the thread,
// FAIL reports an error, anything else streams two tokens.
import { parentPort, workerData } from 'node:worker_threads';

parentPort.on('message', (message) => {
  if (message.type === 'count') {
    parentPort.postMessage({
      type: 'counts',
      id: message.id,
      counts: message.texts.map((t) => t.length),
    });
    return;
  }
  const content = message.messages.at(-1).content;
  if (content.includes('HANG')) return;
  if (content.includes('CRASH')) process.exit(3);
  if (content.includes('FAIL')) {
    parentPort.postMessage({ type: 'error', id: message.id, message: 'model exploded' });
    return;
  }
  const words = [`${workerData.greeting} `, 'world'];
  for (const text of words) parentPort.postMessage({ type: 'token', id: message.id, text });
  setTimeout(
    () => {
      parentPort.postMessage({
        type: 'done',
        id: message.id,
        text: words.join(''),
        finishReason: 'stop',
      });
    },
    Number(workerData.delayMs ?? 0),
  );
});
