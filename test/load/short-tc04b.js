// TC-04B Happy Hour - ~2.5 phút, giữ nguyên peak CCU 8500 buildup + claim 3500
import run from './tc-04b-happy-hour.js';

export const options = {
  scenarios: {
    buildup: {
      executor: 'ramping-vus',
      startTime: '0s',
      startVUs: 0,
      stages: [
        { duration: '25s', target: 3000 },
        { duration: '20s', target: 8500 }
      ],
      tags: { phase: 'buildup' },
      gracefulStop: '20s'
    },
    claim: {
      executor: 'ramping-vus',
      startTime: '45s',
      startVUs: 0,
      stages: [
        { duration: '10s', target: 1000 },
        { duration: '40s', target: 3500 },
        { duration: '40s', target: 3500 },
        { duration: '25s', target: 0 }
      ],
      tags: { phase: 'claim' },
      gracefulStop: '20s'
    }
  },
  thresholds: {
    'http_req_duration{phase:buildup}': ['p(95)<1500'],
    'http_req_failed{phase:buildup}': ['rate<0.02'],
    'http_req_duration{phase:claim}': ['p(95)<2000', 'p(99)<5000'],
    'http_req_failed{phase:claim}': ['rate<0.05']
  }
};
export default run;
