const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'test-secret';
process.env.JWT_EXPIRES_IN = '1h';

const { generateToken, optionalAuth, requireUser } = require('../utils/authUtils');

const createResponse = () => ({
  statusCode: null,
  body: null,
  status(statusCode) {
    this.statusCode = statusCode;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test('optional authentication keeps guest requests unauthenticated', () => {
  const req = { headers: { 'x-guest-mode': 'true' } };
  let continued = false;

  optionalAuth(req, {}, () => {
    continued = true;
  });

  assert.equal(continued, true);
  assert.equal(req.user, null);
});

test('user-only routes reject guest requests', () => {
  const req = { headers: { 'x-guest-mode': 'true' } };
  const res = createResponse();

  requireUser(req, res, () => assert.fail('guest request must not continue'));

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { message: 'Authentication required' });
});

test('user-only routes accept a valid bearer token', async () => {
  const token = generateToken({ _id: 'user-1', email: 'user@example.com', name: 'User' });
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = createResponse();

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Authentication timed out')), 1000);
    requireUser(req, res, () => {
      clearTimeout(timeout);
      resolve();
    });
  });

  assert.equal(req.user.id, 'user-1');
});
