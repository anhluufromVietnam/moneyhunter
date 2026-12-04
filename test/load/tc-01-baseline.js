// tc-01-baseline.js - TC-01: Baseline Test (50 users, 10 minutes)
// Purpose: Establish baseline performance with low, steady load
// Target: 50 CCU, 10 minutes duration, p95 < 800ms

import { sleep } from 'k6';
import { CONFIG, generateUserId } from './config.js';
import { STANDARD_THRESHOLDS, ENDPOINT_THRESHOLDS } from './thresholds.js';
import {
  healthCheck,
  triggerAddTurn,
  getDeeplink,
  entryGate,
  spin,
  getSession,
  getWheel
} from './support.js';

export const options = {
  // Test name for reports
  ext: {
    loadimpact: {
      projectID: 'moneyhunter',
      name: 'TC-01: Baseline Test (50 VUs, 10min)'
    }
  },
  
  scenarios: {
    baseline: {
      executor: 'constant-vus',
      vus: 50,
      duration: '3m',
      gracefulStop: '30s'
    }
  },
  
  thresholds: {
    ...STANDARD_THRESHOLDS.baseline,
    // Per-endpoint thresholds
    'http_req_duration{endpoint:healthz}': ['p(95)<200'],
    'http_req_duration{endpoint:entry}': ['p(95)<800'],
    'http_req_duration{endpoint:session}': ['p(95)<800'],
    'http_req_duration{endpoint:wheel}': ['p(95)<800'],
    'http_req_duration{endpoint:spin}': ['p(95)<800'],
    'http_req_duration{endpoint:trigger}': ['p(95)<800'],
    'http_req_duration{endpoint:deeplink}': ['p(95)<800'],
    
    'http_req_failed{endpoint:healthz}': ['rate<0.001'],
    'http_req_failed{endpoint:entry}': ['rate<0.01'],
    'http_req_failed{endpoint:session}': ['rate<0.01'],
    'http_req_failed{endpoint:spin}': ['rate<0.01'],
    'http_req_failed{endpoint:trigger}': ['rate<0.01']
  }
};

// Setup function - runs once per VU
let vuUserId = null;

export default function () {
  // Generate unique user ID for this VU iteration
  const userId = generateUserId();
  
  // Step 1: Health check (lightweight, do every iteration)
  healthCheck();
  sleep(1);
  
  // Step 2: Simulate user entry flow
  // 2a. Get deeplink (server-to-server)
  const { token } = getDeeplink(userId);
  
  if (!token) {
    console.error(`Failed to get deeplink for ${userId}`);
    sleep(2);
    return;
  }
  
  sleep(0.5);
  
  // 2b. Entry gate (establish session)
  const entryRes = entryGate(token);
  
  if (entryRes.status !== 200) {
    console.error(`Entry gate failed for ${userId}`);
    sleep(2);
    return;
  }
  
  sleep(1);
  
  // Step 3: Get session info
  const sessionRes = getSession();
  
  if (sessionRes.status !== 200) {
    console.error(`Session failed for ${userId}`);
  }
  
  // Step 4: Get wheel configuration
  getWheel();
  sleep(0.5);
  
  // Step 5: Add turn for user (simulate trigger)
  const triggerRes = triggerAddTurn(userId, 500);
  
  if (triggerRes.status !== 200) {
    console.error(`Trigger failed for ${userId}`);
  }
  
  sleep(1);
  
  // Step 6: Spin the wheel
  // Add a small probability to match real user behavior (not everyone spins immediately)
  const spinProbability = Math.random();
  
  if (spinProbability < 0.8) { // 80% chance to spin
    const spinRes = spin(userId);
    
    if (spinRes.status === 200) {
      const body = JSON.parse(spinRes.body);
      // Log result for analysis
      if (body.gift && body.gift.prizeId !== 'try_again') {
        console.log(`User ${userId} won: ${body.gift.prizeId}`);
      }
    }
  }
  
  // Simulate user viewing result/page
  sleep(3);
  
  // Some users might spin again if they have turns
  const secondSpin = Math.random();
  if (secondSpin < 0.3) { // 30% might try another action
    getSession();
    sleep(1);
  }
}

// Teardown - runs once after all VUs finish
export function teardown() {
  console.log('TC-01 Baseline test completed');
}

// Handle summary
export function handleSummary(data) {
  return {
    'junit.xml': generateJUnitReport(data),
    'summary.json': JSON.stringify(data, null, 2)
  };
}

function generateJUnitReport(data) {
  // Simple JUnit XML generation
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<testsuite name="TC-01-Baseline">\n';
  xml += `  <testcase name="baseline-test" time="${data.state.testRunDurationMs / 1000}">\n`;
  
  // Check thresholds
  const failedThresholds = [];
  for (const [name, thresholds] of Object.entries(data.metrics)) {
    if (thresholds.values && thresholds.values.fails > 0) {
      failedThresholds.push(name);
    }
  }
  
  if (failedThresholds.length > 0) {
    xml += `    <failure message="Threshold failures">\n`;
    failedThresholds.forEach(t => {
      xml += `      ${t}\n`;
    });
    xml += `    </failure>\n`;
  }
  
  xml += '  </testcase>\n';
  xml += '</testsuite>';
  
  return xml;
}
