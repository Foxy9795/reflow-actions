import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
const body = await readFile(new URL('./receipt/index.html', import.meta.url));
const port = Number(process.env.PORT ?? 3117);
createServer((request, response) => {
  if (new URL(request.url, 'http://localhost').pathname !== '/') {
    response.writeHead(404).end('Not found');
    return;
  }
  response.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(body);
}).listen(port, '127.0.0.1', () => console.log(`Receipt demo: http://127.0.0.1:${port}/?mode=menu`));
