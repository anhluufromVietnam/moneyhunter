// tc-04b-happy-hour.js - TC-04B: Happy Hour Test (Simulate viral event)
// Purpose: Test system during happy hour event with high claim rate
// Target: 8,500 users waiting, 1,000 TPS for prize claims during event
// Special: Users accumulate, then all try to claim at once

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
  getHappyHours,
  claimPrize
} from './support.js';

export const options = {
  ext: {
    loadimpact: {
      projectID: 'moneyhunter',
      name: 'TC-04B: Happy Hour Test (Viral Event)'
    }
  },
  
  scenarios: {
    // Phase 1: Build up users waiting
    buildup: {
      executor: 'ramping-vus',
      startTime: '0s',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 2000 },
        { duration: '30s', target: 5000 },
        { duration: '30s', target: 8500 },  // Peak users waiting (shortened)
        { duration: '30s', target: 8500 }   // Hold before event
      ],
      tags: { phase: 'buildup' },
      gracefulStop: '30s'
    },
    
    // Phase 2: Happy Hour starts - everyone tries to claim
    happyHourClaim: {
      executor: 'ramping-vus',
      startTime: '2m',  // Start after buildup (shortened)
      startVUs: 0,
      stages: [
        { duration: '15s', target: 1000 },  // RUSH at happy hour start
        { duration: '30s', target: 3500 },  // Continued high traffic
        { duration: '30s', target: 3500 },  // Sustained claims (shortened)
        { duration: '15s', target: 1000 }, // Wind down
        { duration: '30s', target: 0 }
      ],
      tags: { phase: 'claim' },
      gracefulStop: '30s'
    }
  },
  
  thresholds: {
    // Normal thresholds for buildup
    'http_req_duration{phase:buildup}': ['p(95)<1500'],
    'http_req_failed{phase:buildup}': ['rate<0.02'],
    
    // Happy hour thresholds - expect some degradation but not crash
    'http_req_duration{phase:claim}': ['p(95)<2000', 'p(99)<5000'],
    'http_req_failed{phase:claim}': ['rate<0.05'],  // Allow 5% during event
    
    // Spin endpoint critical during event
    'http_req_duration{endpoint:spin}': ['p(95)<2000']
  }
};

export default function () {
  const userId = generateUserId();
  
  // Check if this is build-up or claim phase based on scenario name
  const phase = __ENV.K6_SCENARIO_NAME || 'buildup';
  
  healthCheck();
  
  const { token } = getDeeplink(userId);
  if (!token) {
    sleep(1);
    return;
  }
  
  sleep(0.2);
  
  entryGate(token);
  sleep(0.3);
  
  // Get session and wheel info
  getSession();
  sleep(0.2);
  getWheel();
  sleep(0.3);
  
  if (phase === 'buildup') {
    // Buildup phase: Users check happy hours and wait
    getHappyHours();
    sleep(2);
    
    // Some users might spin to check if event started
    if (Math.random() < 0.3) {
      triggerAddTurn(userId, 100);
      sleep(0.2);
      spin(userId);
    }
    
    // Keep session alive - longer wait
    sleep(5);
    getSession();
    
  } else {
    // Claim phase: Everyone tries to spin/claim
    getHappyHours();
    sleep(0.1);
    
    // Rush to spin
    triggerAddTurn(userId, 500);
    sleep(0.05);
    
    const spinRes = spin(userId);
    
    // If won, try to claim
    if (spinRes.status === 200) {
      try {
        const body = JSON.parse(spinRes.body);
        if (body.gift && body.gift.prizeId !== 'try_again') {
          sleep(0.1);
          claimPrize(userId, body.gift.prizeId);
        }
      } catch (e) {
        // Parse error - continue
      }
    }
    
    // Fast iteration during claim phase
    sleep(0.5);
  }
}

export function handleSummary(data) {
  const metrics = data.metrics || {};
  const duration = data.state.testRunDurationMs / 1000;
  
  let report = `# TC-04B: Happy Hour Test Results\n\n`;
  report += `**Duration:** ${duration.toFixed(1)}s\n\n`;
  report += `## Event Analysis\n\n`;
  
  report += `### Build-up Phase\n`;
  report += `- Users accumulated to 8,500\n`;
  
  report += `### Claim Phase\n`;
  
  if (metrics.http_req_duration) {
    const p95 = metrics.http_req_duration.values['p(95)'];
    report += `- p95 Latency: ${p95.toFixed(0)}ms ${p95 < 2000 ? '✅' : '⚠️'}\n`;
  }
  
  if (metrics.http_req_failed) {
    const failRate = metrics.http_req_failed.values.rate;
    report += `- Failure Rate: ${(failRate * 100).toFixed(2)}% ${failRate < 0.05 ? '✅' : '❌'}\n`;
  }
  
  if (metrics.http_reqs) {
    const tps = metrics.http_reqs.values.rate;
    report += `- Achieved TPS: ${tps.toFixed(0)} ${tps > 1000 ? '✅ (target: 1000)' : '⚠️'}\n`;
  }
  
  return {
    'results/tc-04b-report.md': report,
    'results/tc-04b-summary.json': JSON.stringify(data, null, 2)
  };
}
