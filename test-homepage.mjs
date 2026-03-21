import http from 'http';

const options = {
  hostname: 'localhost',
  port: 3001,
  path: '/',
  method: 'GET'
};

const req = http.request(options, (res) => {
  console.log(`Status Code: ${res.statusCode}`);
  console.log(`Headers:`, res.headers);
  
  let data = '';
  res.on('data', (chunk) => {
    data += chunk;
  });
  
  res.on('end', () => {
    console.log(`Response Body (first 500 chars):`);
    console.log(data.substring(0, 500));
    console.log('\n---\n');
    if (data.includes('404') || data.includes('not-found')) {
      console.log('ERROR: Page returned 404');
    }
    if (data.includes('Radinho') || data.includes('Music')) {
      console.log('SUCCESS: Page loaded with expected content');
    }
  });
});

req.on('error', (error) => {
  console.error('Error:', error);
});

req.end();
