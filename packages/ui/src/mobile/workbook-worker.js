import { workbook } from '../../../../apps/desktop/workers/workbook-codec.mjs';

self.onmessage = async ({ data }) => {
  try {
    const result = await workbook(data);
    self.postMessage(result, data.saving ? [result.buffer] : []);
  } catch {
    self.postMessage(null);
  }
};
