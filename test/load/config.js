// config.js - K6 Load Test Configuration for MoneyHunter
// Base URL: https://moneyhunter.edu-verse.id.vn

export const CONFIG = {
  // Server URLs
  baseUrl: __ENV.BASE_URL || 'https://moneyhunter.edu-verse.id.vn',
  
  // API Keys (use test/mock credentials)
  partnerApiKey: __ENV.PARTNER_API_KEY || 'partner-Jb3Mygo4Gg4KucVX1NpddAaZOIm4M0PZ',
  adminJwt: __ENV.ADMIN_JWT || '',
  
  // Test thresholds (from requirements)
  thresholds: {
    // Vòng quay endpoints
    spin: {
      targetTps: 50,
      maxP95: 800, // ms
      maxFailRate: 0.01 // 1%
    },
    trigger: {
      targetTps: 30,
      maxP95: 800,
      maxFailRate: 0.01
    },
    deeplink: {
      targetTps: 30,
      maxP95: 800,
      maxFailRate: 0.01
    },
    entry: {
      targetTps: 30,
      maxP95: 800,
      maxFailRate: 0.01
    },
    
    // Happy Hour endpoints
    happyHoursList: {
      targetTps: 300,
      maxP95: 800,
      maxFailRate: 0.01
    },
    happyHoursClaim: {
      targetTps: 1000,
      maxP95: 800,
      maxFailRate: 0.01
    },
    
    // General
    healthz: {
      maxP95: 200
    }
  },
  
  // Test scenarios
  scenarios: {
    // TC-01 Baseline: 50 users, 10 minutes
    baseline: {
      vus: 50,
      duration: '10m',
      thresholds: {
        http_req_duration: ['p(95)<800'],
        http_req_failed: ['rate<0.01']
      }
    },
    
    // TC-02 Load: Ramp to 2,000 CCU, hold 30 minutes
    load: {
      stages: [
        { duration: '5m', target: 200 },   // Ramp up to 200
        { duration: '5m', target: 500 },   // Ramp up to 500
        { duration: '10m', target: 1000 },  // Ramp up to 1,000
        { duration: '5m', target: 2000 },   // Ramp up to 2,000
        { duration: '30m', target: 2000 },  // Hold at 2,000
        { duration: '5m', target: 0 }       // Ramp down
      ],
      thresholds: {
        http_req_duration: ['p(95)<800'],
        http_req_failed: ['rate<0.01']
      }
    },
    
    // TC-03 Stress: Step up to 8,000 CCU
    stress: {
      stages: [
        { duration: '5m', target: 1000 },
        { duration: '5m', target: 2000 },
        { duration: '5m', target: 4000 },
        { duration: '5m', target: 6000 },
        { duration: '10m', target: 8000 },
        { duration: '5m', target: 0 }
      ],
      thresholds: {
        http_req_duration: ['p(95)<2000'], // Relaxed for stress
        http_req_failed: ['rate<0.05']     // Allow 5% failures at stress
      }
    },
    
    // TC-04A Spike: 500 to 4,000 CCU in 3 minutes
    spike: {
      stages: [
        { duration: '1m', target: 500 },
        { duration: '3m', target: 4000 },  // Spike up
        { duration: '5m', target: 4000 },   // Hold
        { duration: '3m', target: 500 },   // Ramp down
        { duration: '2m', target: 0 }
      ],
      thresholds: {
        http_req_duration: ['p(95)<1500'],
        http_req_failed: ['rate<0.02']
      }
    },
    
    // TC-04B Happy Hour: 8,500 users waiting + claim
    happyHour: {
      waiting: {
        vus: 8500,
        duration: '10m',
        gracefulStop: '30s'
      },
      claim: {
        stages: [
          { duration: '30s', target: 8500 },
          { duration: '2m', target: 8500 },
          { duration: '30s', target: 0 }
        ]
      },
      thresholds: {
        http_req_duration: ['p(95)<1000'],
        http_req_failed: ['rate<0.05']
      }
    },
    
    // TC-05 Soak: 1,500 CCU continuous for 4-8 hours
    soak: {
      stages: [
        { duration: '5m', target: 1500 },
        { duration: '240m', target: 1500 }, // 4 hours
        { duration: '5m', target: 0 }
      ],
      thresholds: {
        http_req_duration: ['p(95)<800'],
        http_req_failed: ['rate<0.01']
      }
    }
  },
  
  // User pool for testing
  userIdPrefix: 'K6_TEST_USER_',
  
  // Mock data
  mockPoints: {
    min: 100,
    max: 5000
  }
};

// Generate unique user ID for testing
export function generateUserId(prefix = CONFIG.userIdPrefix) {
  const random = Math.random().toString(36).substring(2, 10);
  return `${prefix}${Date.now()}_${random}`;
}

// Generate unique request ID for trigger API
export function generateRequestId(prefix = 'k6') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
}

export default CONFIG;
