const http = require('node:http');

require('./index');

const startedAt = new Date().toISOString();
const port = Number.parseInt(process.env.HEALTH_PORT || '8080', 10);

const server = http.createServer((request, response) => {
  if (request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        ok: true,
        service: 'tryhard-esports-bot',
        startedAt,
      }),
    );
    return;
  }

  if (request.url === '/boot') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: true, booted: true }));
    return;
  }

  response.writeHead(200, { 'content-type': 'text/plain' });
  response.end('Tryhard Esports bot container is running.');
});

server.listen(port, () => {
  console.log(`Health server listening on port ${port}.`);
});
