// TC-05 Soak - 2 phút ở 1500 CCU (bản rút gọn của soak 1500 CCU)
import run from './tc-05-soak.js';

export const options = {
  scenarios: {
    soak: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '20s', target: 1500 },
        { duration: '90s', target: 1500 },
        { duration: '20s', target: 0 }
      ],
      gracefulStop: '20s'
    }
  },
  thresholds: {
    http_req_duration: ['p(95)<1000'],
    http_req_failed: ['rate<0.02']
  }
};
export default run;
