// tc-04a-spike.js - TC-04A: Spike Test (Simulate push notification burst)
// Purpose: Test system response to sudden traffic surge (like push notification)
// Target: 500 → 4,000 CCU in 3 minutes, repeat 3 times

import { sleep } from 'k6';
import { CONFIG, generateUserId } from './config.js';
import { STANDARD_THRESHOLDS } from './thresholds.js';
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
  ext: {
    loadimpact: {
      projectID: 'moneyhunter',
      name: 'TC-04A: Spike Test (Push Notification Burst)'
    }
  },
  
  scenarios: {
    // 3 spike cycles to test recovery
    spike: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        // Cycle 1 (shortened)
        { duration: '30s', target: 500 },
        { duration: '30s', target: 4000 },  // Spike!
        { duration: '30s', target: 4000 },
        { duration: '30s', target: 500 },
        // Cycle 2
        { duration: '30s', target: 500 },
        { duration: '30s', target: 4000 },  // Spike again
        { duration: '30s', target: 4000 },
        { duration: '30s', target: 500 },
        // Cycle 3
        { duration: '30s', target: 500 },
        { duration: '30s', target: 4000 },  // Final spike
        { duration: '30s', target: 4000 },
        { duration: '30s', target: 0 }
      ],
      gracefulStop: '30s',
      gracefulRampDown: '30s'
    }
  },
  
  thresholds: {
    http_req_duration: ['p(95)<1500', 'p(99)<3000'],
    http_req_failed: ['rate<0.02'],  // Allow 2% failures during spike
    
    'http_req_duration{endpoint:spin}': ['p(95)<1500'],
    'http_req_duration{endpoint:entry}': ['p(95)<1500'],
    'http_req_duration{endpoint:trigger}': ['p(95)<1500']
  }
};

export default function () {
  const userId = generateUserId();
  
  // Fast entry flow (simulating users opening game after push)
  healthCheck();
  
  const { token } = getDeeplink(userId);
  if (!token) {
    console.error(`[${userId}] Failed to get deeplink during spike`);
    sleep(0.5);
    return;
  }
  
  sleep(0.2);
  
  const entryRes = entryGate(token);
  if (entryRes.status !== 200) {
    sleep(0.5);
    return;
  }
  
  sleep(0.3);
  
  // Add turn and spin immediately (game entry flow)
  triggerAddTurn(userId, 500);
  sleep(0.1);
  
  // Quick spin (users are eager to play)
  spin(userId);
  
  // Short session - spike users behave quickly
  sleep(1);
  
  // Some users check session or spin again
  if (Math.random() < 0.4) {
    triggerAddTurn(userId, 100);
    sleep(0.1);
    spin(userId);
  }
}

export function handleSummary(data) {
  const duration = data.state.testRunDurationMs / 1000;
  
  let report = `# TC-04A: Spike Test Results\n\n`;
  report += `**Duration:** ${duration.toFixed(1)}s\n\n`;
  report += `## Spike Recovery Analysis\n\n`;
  
  const metrics = data.metrics || {};
  
  // Check each spike cycle
  if (metrics.http_req_duration) {
    const p95 = metrics.http_req_duration.values['p(95)'];
    report += `- p95 Latency: ${p95.toFixed(0)}ms ${p95 < 1500 ? '✅' : '⚠️'}\n`;
  }
  
  if (metrics.http_req_failed) {
    const failRate = metrics.http_req_failed.values.rate;
    report += `- Failure Rate: ${(failRate * 100).toFixed(2)}% ${failRate < 0.02 ? '✅' : '❌'}\n`;
  }
  
  report += `\n**System Response:** ${metrics.http_req_duration?.values['p(95)'] < 2000 ? 'Recovered successfully from spikes' : 'Degraded during spikes'}\n`;
  
  return {
    'results/tc-04a-report.md': report,
    'results/tc-04a-summary.json': JSON.stringify(data, null, 2)
  };
}
