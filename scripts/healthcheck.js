// Docker healthcheck for the API and the batch app.
// Any HTTP answer below 500 means the app is up (a 404 on "/" is fine).
const http = require('http');
const port = process.env.PORT_API || process.env.PORT_BATCH || 3000;
const req = http.get({ host: '127.0.0.1', port, path: '/', timeout: 3000 }, (res) => {
	res.resume();
	process.exit(res.statusCode < 500 ? 0 : 1);
});
req.on('timeout', () => req.destroy());
req.on('error', () => process.exit(1));
