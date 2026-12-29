import { handleApi } from '../server/handlers.js';

export const adapter = (path) => async (request, response) => {
  const ip = String(request.headers['x-real-ip'] || request.socket?.remoteAddress || '');
  const result = await handleApi(path, { method: request.method, headers: request.headers, body: typeof request.body === 'object' ? request.body : {}, ip, local: false });
  response.setHeader('cache-control', 'no-store');
  response.status(result.status).json(result.data);
};
