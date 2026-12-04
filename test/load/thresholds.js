// thresholds.js - K6 Performance Thresholds for MoneyHunter
// Based on requirements from Load Test Document

// Standard thresholds for different test types
export const STANDARD_THRESHOLDS = {
  // TC-01 Baseline thresholds
  baseline: {
    http_req_duration: ['p(95)<800', 'p(99)<1500'],
    http_req_failed: ['rate<0.01'],
    iterations: ['count>100']
  },
  
  // TC-02 Load thresholds (150 TPS target)
  load: {
    http_req_duration: ['p(95)<800', 'p(99)<1500'],
    http_req_failed: ['rate<0.01'],
    // Target 150 TPS for spin endpoints
  },
  
  // TC-03 Stress thresholds (relaxed)
  stress: {
    http_req_duration: ['p(95)<2000', 'p(99)<3000'],
    http_req_failed: ['rate<0.05'],
    http_req_connecting: ['p(95)<100']
  },
  
  // TC-04A Spike thresholds
  spike: {
    http_req_duration: ['p(95)<1500', 'p(99)<2500'],
    http_req_failed: ['rate<0.02'],
    http_req_connecting: ['p(95)<200']
  },
  
  // TC-04B Happy Hour thresholds
  happyHour: {
    // Waiting phase: 300 TPS
    waiting: {
      http_req_duration: ['p(95)<800'],
      http_req_failed: ['rate<0.01']
    },
    // Claim phase: 1000 TPS target
    claim: {
      http_req_duration: ['p(95)<1000'],
      http_req_failed: ['rate<0.03']
    }
  },
  
  // TC-05 Soak thresholds (stability focus)
  soak: {
    http_req_duration: ['p(95)<800', 'p(99)<1200'],
    http_req_failed: ['rate<0.01'],
    // Memory leak detection
    vus: ['value<=2000']
  },
  
  // TC-06 Concurrency thresholds
  concurrency: {
    http_req_duration: ['p(95)<1000'],
    http_req_failed: ['rate<0.02']
  }
};

// Per-endpoint thresholds based on requirements
export const ENDPOINT_THRESHOLDS = {
  // POST /v1/spin - Target: ≥ 50 TPS
  spin: {
    targetTps: 50,
    thresholds: {
      http_req_duration: ['p(95)<800'],
      http_req_failed: ['rate<0.01']
    }
  },
  
  // POST /v1/trigger - Target: ≥ 30 TPS
  trigger: {
    targetTps: 30,
    thresholds: {
      http_req_duration: ['p(95)<800'],
      http_req_failed: ['rate<0.01']
    }
  },
  
  // POST /v1/session/deeplink - Target: ≥ 30 TPS
  deeplink: {
    targetTps: 30,
    thresholds: {
      http_req_duration: ['p(95)<800'],
      http_req_failed: ['rate<0.01']
    }
  },
  
  // GET /entry - Target: ≥ 30 TPS
  entry: {
    targetTps: 30,
    thresholds: {
      http_req_duration: ['p(95)<800'],
      http_req_failed: ['rate<0.01']
    }
  },
  
  // GET /v1/happy-hours - Target: ≥ 300 TPS during waiting
  happyHoursList: {
    targetTps: 300,
    thresholds: {
      http_req_duration: ['p(95)<800'],
      http_req_failed: ['rate<0.01']
    }
  },
  
  // POST /v1/happy-hours/:id/claim - Target: ≥ 1000 TPS
  happyHoursClaim: {
    targetTps: 1000,
    thresholds: {
      http_req_duration: ['p(95)<1000'],
      http_req_failed: ['rate<0.03']
    }
  },
  
  // GET /healthz - Should be fast
  healthz: {
    thresholds: {
      http_req_duration: ['p(95)<200', 'p(99)<500']
    }
  }
};

// Target TPS summary from requirements
export const TARGET_TPS = {
  spin: 50,
  trigger: 30,
  deeplink: 30,
  entry: 30,
  happyHoursList: 300,      // During waiting
  happyHoursClaim: 1000,    // During claim
  totalPeak: 2000           // Happy Hour peak total
};

// CCU targets from requirements
export const TARGET_CCU = {
  normal: 2000,             // Normal operation
  peak: 4000,               // Peak load (3 min spike)
  stress: 8000,             // Stress test
  happyHourWaiting: 8500,   // Happy Hour waiting
  soak: 1500                // Soak test
};

// Response time targets (for validation)
export const RESPONSE_TIME_TARGETS = {
  p95: 800,      // milliseconds
  p99: 1500,     // milliseconds
  max: 3000      // milliseconds
};

// Helper function to validate threshold name
export function isValidThreshold(name) {
  const validThresholds = [
    'http_req_duration',
    'http_req_failed', 
    'http_req_connecting',
    'http_req_receiving',
    'http_req_sending',
    'http_req_blocked',
    'iteration_duration',
    'iterations',
    'vus',
    'errors',
    'data_received',
    'data_sent'
  ];
  return validThresholds.includes(name);
}

// Helper to parse threshold string
export function parseThreshold(thresholdStr) {
  // Parse strings like 'p(95)<800' into { type: 'p', percentile: 95, operator: '<', value: 800 }
  const match = thresholdStr.match(/(p\((\d+)\)|avg|max|min|med|count|value)\s*([<>=!]+)\s*(\d+)/);
  
  if (!match) return null;
  
  return {
    type: match[1],
    percentile: match[2] ? parseInt(match[2]) : null,
    operator: match[3],
    value: parseInt(match[4])
  };
}

export default {
  STANDARD_THRESHOLDS,
  ENDPOINT_THRESHOLDS,
  TARGET_TPS,
  TARGET_CCU,
  RESPONSE_TIME_TARGETS,
  isValidThreshold,
  parseThreshold
};
