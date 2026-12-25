import { processPixels } from "./background.js";
self.onmessage = async (e) => {
    const output = await processPixels(e.data.data, e.data.opts);
    self.postMessage(output, { transfer: [output.buffer] });
};
