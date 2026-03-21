import http from 'http';

const options = {
  hostname: 'localhost',
  port: 3001,
  path: '/',
  method: 'GET'
};

const req = http.request(options, (res) => {
  console.log(`✓ Status Code: ${res.statusCode}`);
  if (res.statusCode === 200) {
    console.log('✓ Homepage loaded successfully!');
  } else if (res.statusCode === 404) {
    console.log('✗ Homepage returned 404');
  }
  process.exit(0);
});

req.on('error', (error) => {
  console.error('✗ Connection error:', error.message);
  process.exit(1);
});

req.end();
