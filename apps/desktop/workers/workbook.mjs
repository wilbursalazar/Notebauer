import { parentPort, workerData } from 'node:worker_threads';
import { workbook } from './workbook-codec.mjs';

workbook(workerData).then(result => parentPort.postMessage(result), () => parentPort.postMessage(null));
