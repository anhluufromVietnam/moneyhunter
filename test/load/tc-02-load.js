// tc-02-load.js - TC-02: Load Test (Progressive ramp to 2,000 CCU)
// Purpose: Test system under increasing load to find breaking points
// Target: 200 → 500 → 1,000 → 2,000 CCU, hold at 2,000 for 30 min
// Total duration: ~60 minutes

import { sleep } from 'k6';
import { CONFIG, generateUserId } from './config.js';
import { STANDARD_THRESHOLDS, TARGET_TPS } from './thresholds.js';
import {
  healthCheck,
  triggerAddTurn,
  getDeeplink,
  entryGate,
  spin,
  getSession,
  getWheel,
  getHappyHours
} from './support.js';

export const options = {
  ext: {
    loadimpact: {
      projectID: 'moneyhunter',
      name: 'TC-02: Load Test (2000 CCU Peak)'
    }
  },
  
  scenarios: {
    // Main load test with progressive ramp
    load: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: 200 },    // Ramp to 200
        { duration: '1m', target: 500 },    // Ramp to 500
        { duration: '1m', target: 1000 },  // Ramp to 1,000
        { duration: '1m', target: 2000 },   // Ramp to 2,000
        { duration: '2m', target: 2000 },   // Hold at 2,000 (main test - shortened)
        { duration: '30s', target: 0 }       // Ramp down
      ],
      gracefulStop: '30s',
      gracefulRampDown: '30s'
    }
  },
  
  thresholds: {
    ...STANDARD_THRESHOLDS.load,
    // Stricter thresholds for key endpoints
    'http_req_duration{endpoint:entry}': ['p(95)<800', 'p(99)<1200'],
    'http_req_duration{endpoint:spin}': ['p(95)<800', 'p(99)<1200'],
    'http_req_duration{endpoint:session}': ['p(95)<600'],
    'http_req_duration{endpoint:happy-hours}': ['p(95)<800'],
    
    // Failure thresholds by endpoint
    'http_req_failed{endpoint:healthz}': ['rate<0.001'],
    'http_req_failed{endpoint:entry}': ['rate<0.01'],
    'http_req_failed{endpoint:spin}': ['rate<0.01'],
    'http_req_failed{endpoint:trigger}': ['rate<0.01']
  }
};

// Weighted distribution for user actions (simulates real usage)
const ACTION_WEIGHTS = {
  spin: 0.40,          // 40% spin
  viewWheel: 0.20,     // 20% view wheel
  checkSession: 0.15,  // 15% check session
  happyHours: 0.15,    // 15% check happy hours
  refresh: 0.10        // 10% refresh/other
};

function getRandomAction() {
  const rand = Math.random();
  let cumulative = 0;
  
  for (const [action, weight] of Object.entries(ACTION_WEIGHTS)) {
    cumulative += weight;
    if (rand < cumulative) return action;
  }
  
  return 'spin';
}

export default function () {
  const userId = generateUserId();
  
  // 1. Entry flow (every user must enter first)
  healthCheck();
  
  const { token } = getDeeplink(userId);
  if (!token) {
    console.error(`[${userId}] Failed to get deeplink`);
    sleep(2);
    return;
  }
  
  sleep(0.5);
  
  const entryRes = entryGate(token);
  if (entryRes.status !== 200) {
    console.error(`[${userId}] Entry failed`);
    sleep(2);
    return;
  }
  
  sleep(1);
  
  // Give user some turns via trigger
  triggerAddTurn(userId, Math.floor(Math.random() * 500) + 100);
  sleep(0.5);
  
  // 2. Main user session - mix of actions
  const thinkTime = Math.floor(Math.random() * 3) + 2; // 2-5 seconds between actions
  
  // Each user performs 1-5 actions
  const actionsCount = Math.floor(Math.random() * 5) + 1;
  
  for (let i = 0; i < actionsCount; i++) {
    const action = getRandomAction();
    
    switch (action) {
      case 'spin':
        triggerAddTurn(userId, Math.floor(Math.random() * 300) + 100);
        sleep(0.3);
        spin(userId);
        break;
        
      case 'viewWheel':
        getWheel();
        break;
        
      case 'checkSession':
        getSession();
        break;
        
      case 'happyHours':
        getHappyHours();
        break;
        
      case 'refresh':
        // Simulate page refresh/re-entry
        getSession();
        getWheel();
        break;
    }
    
    sleep(thinkTime);
  }
  
  // Final check before ending
  if (Math.random() < 0.3) {
    getSession();
  }
}

export function handleSummary(data) {
  return {
    'junit-tc02.xml': generateJUnitReport(data),
    'results/tc-02-summary.json': JSON.stringify(data, null, 2)
  };
}

function generateJUnitReport(data) {
  const duration = data.state.testRunDurationMs / 1000;
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<testsuite name="TC-02-Load" tests="1">\n';
  xml += `  <testcase name="load-test-2000-ccu" time="${duration}">\n`;
  
  // Check threshold failures
  const failures = [];
  for (const [name, metric] of Object.entries(data.metrics || {})) {
    if (metric.thresholds) {
      for (const [threshold, result] of Object.entries(metric.thresholds)) {
        if (result.fails > 0) {
          failures.push(`${name}: ${threshold}`);
        }
      }
    }
  }
  
  if (failures.length > 0) {
    xml += '    <failure>\n';
    failures.forEach(f => xml += `      ${f}\n`);
    xml += '    </failure>\n';
  }
  
  // Add throughput metrics
  const spinMetric = data.metrics['http_req_duration{endpoint:spin}'];
  if (spinMetric) {
    xml += `    <system-out>Spin p95: ${spinMetric.values.p(95)}ms</system-out>\n`;
  }
  
  xml += '  </testcase>\n';
  xml += '</testsuite>';
  
  return xml;
}
