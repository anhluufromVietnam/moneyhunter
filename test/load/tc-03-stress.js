// tc-03-stress.js - TC-03: Stress Test (Find breaking point)
// Purpose: Push system beyond limits to find failure point
// Target: 1000 → 2000 → 4000 → 6000 → 8000 CCU (step up)
// Expected: System should degrade gracefully, not crash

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
      name: 'TC-03: Stress Test (Find Breaking Point)'
    }
  },
  
  scenarios: {
    stress: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 1000 },   // Stage 1: 1000 CCU
        { duration: '30s', target: 2000 },   // Stage 2: 2000 CCU
        { duration: '30s', target: 4000 },   // Stage 3: 4000 CCU
        { duration: '30s', target: 6000 },   // Stage 4: 6000 CCU
        { duration: '1m', target: 8000 },  // Stage 5: 8000 CCU (stress - shortened)
        { duration: '30s', target: 0 }       // Ramp down
      ],
      gracefulStop: '30s',
      gracefulRampDown: '30s'
    }
  },
  
  thresholds: {
    // Relaxed thresholds for stress test - we want to see where it breaks
    http_req_duration: ['p(95)<3000', 'p(99)<5000'],
    http_req_failed: ['rate<0.05'],  // Allow up to 5% failures at stress
    
    // Per-endpoint relaxed thresholds
    'http_req_duration{endpoint:spin}': ['p(95)<3000'],
    'http_req_duration{endpoint:entry}': ['p(95)<3000'],
    'http_req_duration{endpoint:trigger}': ['p(95)<3000'],
    
    // But no complete failures
    'http_req_failed{endpoint:healthz}': ['rate<0.02']
  }
};

export default function () {
  const userId = generateUserId();
  
  // Entry flow
  healthCheck();
  
  const { token } = getDeeplink(userId);
  if (!token) {
    sleep(1);
    return;
  }
  
  sleep(0.3);
  
  entryGate(token);
  sleep(0.5);
  
  // Add turns
  triggerAddTurn(userId, 500);
  sleep(0.2);
  
  // Aggressive spin under stress
  const spinCount = Math.floor(Math.random() * 3) + 1;
  
  for (let i = 0; i < spinCount; i++) {
    // Try to spin (may fail under stress)
    triggerAddTurn(userId, 100);
    sleep(0.1);
    spin(userId);
    sleep(0.5);
  }
  
  // Quick session check
  if (Math.random() < 0.5) {
    getSession();
  }
}

export function handleSummary(data) {
  const duration = data.state.testRunDurationMs / 1000;
  
  // Find the breaking point
  const metrics = data.metrics || {};
  const peakRps = metrics.http_reqs ? metrics.http_reqs.values.rate : 0;
  const p95 = metrics.http_req_duration ? metrics.http_req_duration.values['p(95)'] : 0;
  const failRate = metrics.http_req_failed ? metrics.http_req_failed.values.rate : 0;
  
  let report = `# TC-03: Stress Test Results\n\n`;
  report += `**Duration:** ${duration.toFixed(1)}s\n`;
  report += `**Peak Throughput:** ${peakRps.toFixed(1)} req/s\n`;
  report += `**p95 Latency:** ${p95.toFixed(0)}ms\n`;
  report += `**Failure Rate:** ${(failRate * 100).toFixed(2)}%\n\n`;
  
  report += `## Breaking Point Analysis\n\n`;
  
  if (p95 > 5000) {
    report += `- ⚠️ Latency exceeded 5s - system under heavy stress\n`;
  }
  if (failRate > 0.05) {
    report += `- ❌ Failure rate exceeded 5% - system may be overloaded\n`;
  }
  if (peakRps > 600) {
    report += `- ✅ Achieved target TPS: ${peakRps.toFixed(0)} req/s\n`;
  }
  
  return {
    'results/tc-03-report.md': report,
    'results/tc-03-summary.json': JSON.stringify(data, null, 2)
  };
}
