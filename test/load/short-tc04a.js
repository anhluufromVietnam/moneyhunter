// TC-04A Spike - 2 phút, một chu kỳ spike 500→4000 giữ nguyên CCU
import run from './tc-04a-spike.js';

export const options = {
  scenarios: {
    spike: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '20s', target: 500 },
        { duration: '20s', target: 4000 },
        { duration: '40s', target: 4000 },
        { duration: '40s', target: 500 }
      ],
      gracefulStop: '20s'
    }
  },
  thresholds: {
    http_req_duration: ['p(95)<1500'],
    http_req_failed: ['rate<0.02']
  }
};
export default run;
