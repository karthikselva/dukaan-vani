import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RtcRole, RtcTokenBuilder } from 'agora-token';
import { deviceAuthorized, deviceStartBody, DEVICE_LIMITS } from './device-contract';

const appId = 'a'.repeat(32);
const cert = 'b'.repeat(32);
const channel = `dv-${'0123456789abcdef01234567'}`;

test('an RTC-only token for uid 1000 fits the firmware buffers', () => {
  const expire = Math.floor(Date.now() / 1000) + 900;
  const token = RtcTokenBuilder.buildTokenWithUid(appId, cert, channel, 1000, RtcRole.PUBLISHER, expire, expire);
  assert.ok(token.length < DEVICE_LIMITS.token, `token ${token.length} chars`);
  const body = deviceStartBody({ agent_id: 'A'.repeat(40), app_id: appId, channel, token, uid: 1000 });
  assert.equal(body.transport, 'agora');
  assert.equal(body.uid, 1000);
  assert.ok(JSON.stringify(body).length < DEVICE_LIMITS.body);
});

test('overlong fields are refused instead of failing on the chip', () => {
  assert.throws(() => deviceStartBody({ agent_id: 'x', app_id: appId, channel, token: 't'.repeat(512), uid: 1000 }), /token/);
  assert.throws(() => deviceStartBody({ agent_id: 'x', app_id: appId, channel: 'c'.repeat(64), token: 't', uid: 1000 }), /channel/);
});

test('device secret check', () => {
  const secret = 'abcdefghijklmnopqrstuvwxyz012345';
  assert.equal(deviceAuthorized(`Bearer ${secret}`, secret), true);
  assert.equal(deviceAuthorized(`Bearer ${secret}x`, secret), false);
  assert.equal(deviceAuthorized(secret, secret), false);
  assert.equal(deviceAuthorized(null, secret), false);
  assert.equal(deviceAuthorized('Bearer ', ''), false);
  assert.equal(deviceAuthorized(`Bearer ${secret}`, undefined), false);
});
