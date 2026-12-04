// TC-03 Stress - 2 phút, giữ nguyên CCU 1000→2000→4000→6000→8000
import run from './tc-03-stress.js';

export const options = {
  scenarios: {
    stress: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '15s', target: 1000 },
        { duration: '15s', target: 2000 },
        { duration: '15s', target: 4000 },
        { duration: '15s', target: 6000 },
        { duration: '40s', target: 8000 },
        { duration: '30s', target: 0 }
      ],
      gracefulStop: '20s'
    }
  },
  thresholds: {
    http_req_duration: ['p(95)<2000'],
    http_req_failed: ['rate<0.05']
  }
};
export default run;
