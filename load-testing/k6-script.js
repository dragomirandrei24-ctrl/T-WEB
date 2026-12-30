import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    // Level 1: Baseline Load
    { duration: '30s', target: 10 },
    // Level 2: Stress / Sustained Load
    { duration: '1m', target: 50 },
    // Level 3: Peak Spike Load
    { duration: '30s', target: 150 },
    // Recovery
    { duration: '20s', target: 0 }
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'], // < 1% errors
    http_req_duration: ['p(95)<300'] // 95% of requests under 300ms
  }
};

const BASE_URL = __ENV.API_URL || 'http://localhost:5000';

export default function () {
  // 1. Browse catalog with pagination and filtering
  const catalogRes = http.get(`${BASE_URL}/api/products?page=1&limit=12&sortBy=price_asc`);
  check(catalogRes, {
    'catalog status is 200': (r) => r.status === 200,
    'has products array': (r) => r.status === 200 && JSON.parse(r.body).products.length > 0
  });

  sleep(1);

  // 2. Fetch single product details
  const detailRes = http.get(`${BASE_URL}/api/products?limit=1`);
  if (detailRes.status === 200) {
    const products = JSON.parse(detailRes.body).products;
    if (products.length > 0) {
      const prodId = products[0].id;
      const singleRes = http.get(`${BASE_URL}/api/products/${prodId}`);
      check(singleRes, {
        'product detail is 200': (r) => r.status === 200
      });
    }
  }

  sleep(2);
}
