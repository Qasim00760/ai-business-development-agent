// Runs the background jobs once from the command line: npm run tick
import { tick } from '../worker.js';

const result = await tick();
console.log(JSON.stringify(result, null, 2));
