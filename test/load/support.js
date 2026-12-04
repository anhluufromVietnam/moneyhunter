// support.js - K6 Support Functions for MoneyHunter Load Test

import http from 'k6/http';
import { check, sleep } from 'k6';
import { CONFIG, generateUserId, generateRequestId } from './config.js';

// Cookie jar for session management
const jar = new http.CookieJar();

/**
 * Health check - GET /healthz
 */
export function healthCheck(baseUrl = CONFIG.baseUrl) {
  const res = http.get(`${baseUrl}/healthz`, {
    tags: { endpoint: 'healthz' }
  });
  
  check(res, {
    'healthz status is 200': (r) => r.status === 200,
    'healthz returns ok': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.ok === true;
      } catch {
        return false;
      }
    }
  });
  
  return res;
}

/**
 * Trigger API - Add turns to user (partner key required)
 * POST /v1/trigger
 */
export function triggerAddTurn(userId, donatePoints = 500, baseUrl = CONFIG.baseUrl) {
  const payload = JSON.stringify({
    userId: userId,
    amount: 1,
    source: 'loyalty-green',
    donate_points: donatePoints,
    request_id: generateRequestId('trigger')
  });
  
  const params = {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${CONFIG.partnerApiKey}`
    },
    tags: { endpoint: 'trigger' }
  };
  
  const res = http.post(`${baseUrl}/v1/trigger`, payload, params);
  
  check(res, {
    'trigger status is 200': (r) => r.status === 200,
    'trigger success': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.success === true;
      } catch {
        return false;
      }
    },
    'trigger added turn': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.added >= 1 || body.idempotent === true;
      } catch {
        return false;
      }
    }
  });
  
  return res;
}

/**
 * Get Deeplink Token - POST /v1/session/deeplink
 */
export function getDeeplink(userId, baseUrl = CONFIG.baseUrl) {
  const payload = JSON.stringify({
    account_id: userId
  });
  
  const params = {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${CONFIG.partnerApiKey}`
    },
    tags: { endpoint: 'deeplink' }
  };
  
  const res = http.post(`${baseUrl}/v1/session/deeplink`, payload, params);
  
  let deeplink = null;
  let token = null;
  
  check(res, {
    'deeplink status is 200': (r) => r.status === 200,
    'deeplink success': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.success === true && body.deeplink;
      } catch {
        return false;
      }
    }
  });
  
  if (res.status === 200) {
    try {
      const body = JSON.parse(res.body);
      deeplink = body.deeplink;
      // Extract token from deeplink URL using regex (K6 doesn't support URL constructor)
      const tokenMatch = deeplink.match(/[?&]token=([^&]+)/);
      token = tokenMatch ? tokenMatch[1] : null;
    } catch (e) {
      console.error('Failed to parse deeplink response:', e.message);
    }
  }
  
  return { res, deeplink, token };
}

/**
 * Entry Gate - GET /entry?token=...
 * Sets session cookies
 */
export function entryGate(token, baseUrl = CONFIG.baseUrl) {
  const params = {
    headers: {
      'Accept': 'application/json'
    },
    tags: { endpoint: 'entry' }
  };
  
  const res = http.get(`${baseUrl}/entry?token=${encodeURIComponent(token)}`, params);
  
  check(res, {
    'entry status is 200': (r) => r.status === 200,
    'entry valid': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.valid === true;
      } catch {
        return false;
      }
    }
  });
  
  return res;
}

/**
 * Spin - POST /v1/spin
 * Requires session cookie or JWT
 */
export function spin(userId, token = null, baseUrl = CONFIG.baseUrl) {
  const payload = JSON.stringify({
    userId: userId
  });
  
  const params = {
    headers: {
      'Content-Type': 'application/json'
    },
    tags: { endpoint: 'spin' }
  };
  
  if (token) {
    params.headers['Authorization'] = `Bearer ${token}`;
  }
  
  const res = http.post(`${baseUrl}/v1/spin`, payload, params);
  
  check(res, {
    'spin status is 200': (r) => [200, 409].includes(r.status), // 409 = no turns left
    'spin has result': (r) => {
      if (r.status === 409) return true; // no turns
      try {
        const body = JSON.parse(r.body);
        return body.spinId !== undefined;
      } catch {
        return false;
      }
    }
  });
  
  return res;
}

/**
 * Get Session - GET /v1/session
 */
export function getSession(baseUrl = CONFIG.baseUrl) {
  const params = {
    headers: {
      'Content-Type': 'application/json'
    },
    tags: { endpoint: 'session' }
  };
  
  const res = http.get(`${baseUrl}/v1/session`, params);
  
  check(res, {
    'session status is 200': (r) => r.status === 200,
    'session has userId': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.userId !== undefined;
      } catch {
        return false;
      }
    }
  });
  
  return res;
}

/**
 * Get Wheel - GET /v1/wheel
 */
export function getWheel(baseUrl = CONFIG.baseUrl) {
  const params = {
    headers: {
      'Accept': 'application/json'
    },
    tags: { endpoint: 'wheel' }
  };
  
  const res = http.get(`${baseUrl}/v1/wheel`, params);
  
  check(res, {
    'wheel status is 200': (r) => r.status === 200,
    'wheel has slots': (r) => {
      try {
        const body = JSON.parse(r.body);
        return Array.isArray(body.slots);
      } catch {
        return false;
      }
    }
  });
  
  return res;
}

/**
 * Get Happy Hours - GET /v1/happy-hours
 */
export function getHappyHours(baseUrl = CONFIG.baseUrl) {
  const params = {
    headers: {
      'Accept': 'application/json'
    },
    tags: { endpoint: 'happy-hours' }
  };
  
  const res = http.get(`${baseUrl}/v1/happy-hours`, params);
  
  check(res, {
    'happy-hours status is 200': (r) => r.status === 200,
    'happy-hours has sessions': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.userId !== undefined;
      } catch {
        return false;
      }
    }
  });
  
  return res;
}

/**
 * Claim Happy Hour - POST /v1/happy-hours/:sessionId/claim
 */
export function claimHappyHour(sessionId, userId, token = null, baseUrl = CONFIG.baseUrl) {
  const payload = JSON.stringify({
    userId: userId
  });
  
  const params = {
    headers: {
      'Content-Type': 'application/json'
    },
    tags: { endpoint: 'happy-hours-claim' }
  };
  
  if (token) {
    params.headers['Authorization'] = `Bearer ${token}`;
  }
  
  const res = http.post(
    `${baseUrl}/v1/happy-hours/${encodeURIComponent(sessionId)}/claim`,
    payload,
    params
  );
  
  check(res, {
    'claim completed': (r) => [200, 403, 409].includes(r.status)
  });
  
  return res;
}

/**
 * Claim Prize - POST /v1/gifts/:prizeId/claim
 * Used in happy hour test when user wins
 */
export function claimPrize(userId, prizeId, baseUrl = CONFIG.baseUrl) {
  const payload = JSON.stringify({
    userId: userId
  });
  
  const params = {
    headers: {
      'Content-Type': 'application/json'
    },
    tags: { endpoint: 'claim-prize' }
  };
  
  const res = http.post(
    `${baseUrl}/v1/gifts/${encodeURIComponent(prizeId)}/claim`,
    payload,
    params
  );
  
  check(res, {
    'claim status is 200 or 409': (r) => [200, 409, 404].includes(r.status)
  });
  
  return res;
}

/**
 * Get User Gifts - GET /v1/gifts
 */
export function getGifts(baseUrl = CONFIG.baseUrl) {
  const params = {
    headers: {
      'Accept': 'application/json'
    },
    tags: { endpoint: 'gifts' }
  };
  
  const res = http.get(`${baseUrl}/v1/gifts`, params);
  
  check(res, {
    'gifts status is 200': (r) => r.status === 200
  });
  
  return res;
}

/**
 * Demo Points (dev only) - GET /v1/demo/points
 */
export function getDemoPoints(baseUrl = CONFIG.baseUrl) {
  const res = http.get(`${baseUrl}/v1/demo/points`, {
    tags: { endpoint: 'demo-points' }
  });
  
  check(res, {
    'demo-points status is 200 or 404': (r) => [200, 404].includes(r.status)
  });
  
  return res;
}

/**
 * Create user flow: get deeplink -> entry -> session
 * Returns session cookies for subsequent requests
 */
export function createUserFlow(baseUrl = CONFIG.baseUrl) {
  const userId = generateUserId();
  
  // 1. Get deeplink
  const { res: dlRes, deeplink, token } = getDeeplink(userId, baseUrl);
  
  if (!token) {
    console.error('Failed to get deeplink token');
    return { userId, success: false };
  }
  
  // 2. Entry gate (establishes session)
  const entryRes = entryGate(token, baseUrl);
  
  if (entryRes.status !== 200) {
    console.error('Entry gate failed');
    return { userId, success: false };
  }
  
  // Small delay to simulate real user behavior
  sleep(0.5);
  
  return {
    userId,
    success: true,
    token,
    cookies: entryRes.cookies || {}
  };
}

/**
 * Full spin cycle: create user -> add turn -> spin
 */
export function fullSpinCycle(baseUrl = CONFIG.baseUrl) {
  // Create user and establish session
  const { userId, success, token } = createUserFlow(baseUrl);
  
  if (!success) {
    return { success: false, stage: 'create_user' };
  }
  
  // Add turn via trigger
  const triggerRes = triggerAddTurn(userId, 500, baseUrl);
  
  if (triggerRes.status !== 200) {
    return { success: false, stage: 'trigger' };
  }
  
  sleep(0.3);
  
  // Spin the wheel
  const spinRes = spin(userId, token, baseUrl);
  
  return {
    success: spinRes.status === 200,
    userId,
    spinResult: spinRes.status === 200 ? JSON.parse(spinRes.body) : null
  };
}

// Export all functions
export default {
  healthCheck,
  triggerAddTurn,
  getDeeplink,
  entryGate,
  spin,
  getSession,
  getWheel,
  getHappyHours,
  claimHappyHour,
  getGifts,
  getDemoPoints,
  createUserFlow,
  fullSpinCycle
};
