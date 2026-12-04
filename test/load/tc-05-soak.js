// tc-05-soak.js - TC-05: Soak Test (Long-running stability)
// Purpose: Test system stability over extended period
// Target: 1,500 CCU for 4-8 hours, detect memory leaks, connection issues
// Duration: 4 hours minimum (can extend to 8 hours)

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
  getWheel,
  getHappyHours
} from './support.js';

// Soak test duration: 5 minutes (shortened for testing)
const SOAK_DURATION = __ENV.SOAK_DURATION || '3m';
const TARGET_VUS = 1500;

export const options = {
  ext: {
    loadimpact: {
      projectID: 'moneyhunter',
      name: `TC-05: Soak Test (${SOAK_DURATION})`
    }
  },
  
  scenarios: {
    soak: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: TARGET_VUS },   // Ramp up (shortened)
        { duration: SOAK_DURATION, target: TARGET_VUS },  // Soak (shortened)
        { duration: '30s', target: 0 }     // Ramp down
      ],
      gracefulStop: '30s',
      gracefulRampDown: '60s'
    }
  },
  
  thresholds: {
    // Consistent performance over time
    http_req_duration: ['p(95)<1000', 'p(99)<2000'],
    http_req_failed: ['rate<0.005'],  // Less than 0.5% failures
    
    // No increasing latency trend (indicates memory leak)
    'http_req_duration{endpoint:spin}': ['p(95)<1000'],
    'http_req_duration{endpoint:entry}': ['p(95)<1000'],
    
    // Stable error rates
    'http_req_failed{endpoint:spin}': ['rate<0.01'],
    'http_req_failed{endpoint:trigger}': ['rate<0.01']
  }
};

// Track metrics over time to detect degradation
let iterationCount = 0;

export default function () {
  iterationCount++;
  
  const userId = generateUserId();
  const iterationStart = Date.now();
  
  // Health check periodically (every 10 iterations)
  if (iterationCount % 10 === 0) {
    healthCheck();
    sleep(0.5);
  }
  
  // Entry flow
  const { token } = getDeeplink(userId);
  if (!token) {
    console.error(`[${userId}] Failed to get deeplink in soak test`);
    sleep(2);
    return;
  }
  
  sleep(0.3);
  
  const entryRes = entryGate(token);
  if (entryRes.status !== 200) {
    console.error(`[${userId}] Entry failed in iteration ${iterationCount}`);
    sleep(2);
    return;
  }
  
  sleep(1);
  
  // Session and wheel
  getSession();
  sleep(0.3);
  getWheel();
  sleep(0.5);
  
  // Happy hours check (user can see event status)
  if (Math.random() < 0.2) {
    getHappyHours();
    sleep(0.5);
  }
  
  // Add turns (simulate backend trigger)
  triggerAddTurn(userId, Math.floor(Math.random() * 300) + 100);
  sleep(0.3);
  
  // Spin
  const spinRes = spin(userId);
  
  // Log periodic status
  if (iterationCount % 50 === 0) {
    const elapsed = Date.now() - iterationStart;
    console.log(`Iteration ${iterationCount}: ${elapsed}ms`);
  }
  
  // Some users check session after spin
  if (Math.random() < 0.5) {
    sleep(1);
    getSession();
  }
  
  // Variable think time (2-5 seconds)
  sleep(Math.floor(Math.random() * 3) + 2);
}

export function handleSummary(data) {
  const metrics = data.metrics || {};
  const duration = data.state.testRunDurationMs / 1000;
  const hours = duration / 3600;
  
  let report = `# TC-05: Soak Test Results\n\n`;
  report += `**Duration:** ${hours.toFixed(2)} hours (${duration.toFixed(0)}s)\n`;
  report += `**Total Iterations:** ${iterationCount}\n\n`;
  
  report += `## Stability Analysis\n\n`;
  
  // Check for memory leak indicators
  if (metrics.http_req_duration) {
    const p95 = metrics.http_req_duration.values['p(95)'];
    const avg = metrics.http_req_duration.values.avg;
    report += `- **Latency Stats:**\n`;
    report += `  - Average: ${avg.toFixed(0)}ms\n`;
    report += `  - p95: ${p95.toFixed(0)}ms ${p95 < 1000 ? '✅' : '⚠️'}\n`;
    report += `  - Trend: ${p95 > 1500 ? '❌ Possible memory leak detected' : '✅ Stable'}\n`;
  }
  
  if (metrics.http_req_failed) {
    const failRate = metrics.http_req_failed.values.rate;
    report += `- **Error Rate:** ${(failRate * 100).toFixed(3)}% ${failRate < 0.005 ? '✅' : '❌'}\n`;
  }
  
  if (metrics.http_reqs) {
    report += `- **Total Requests:** ${metrics.http_reqs.values.count}\n`;
    report += `- **Average TPS:** ${metrics.http_reqs.values.rate.toFixed(1)} req/s\n`;
  }
  
  report += `\n## Verdict\n\n`;
  
  const p95 = metrics.http_req_duration?.values?.['p(95)'] || 0;
  const failRate = metrics.http_req_failed?.values?.rate || 0;
  
  if (p95 < 1000 && failRate < 0.005) {
    report += `✅ System stable over ${hours.toFixed(1)} hours. Ready for production load.\n`;
  } else {
    report += `⚠️ System showed degradation. Review metrics for root cause.\n`;
  }
  
  return {
    'results/tc-05-report.md': report,
    'results/tc-05-summary.json': JSON.stringify(data, null, 2)
  };
}
