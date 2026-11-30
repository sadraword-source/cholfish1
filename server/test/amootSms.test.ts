import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AmootSmsError,
  buildPatternValues,
  getAmootSmsConfigStatus,
  normalizeMobileForAmoot,
  sendOtpWithPattern,
} from '../src/utils/sms.js';

const TOKEN = 'test-token-secret-value';
const realFetch = globalThis.fetch;
let lastRequest: { url: string; init: RequestInit } | null = null;
let fetchCallCount = 0;

function mockFetch(responseBody: string, status = 200): void {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    fetchCallCount += 1;
    lastRequest = { url: String(input), init: init ?? {} };
    return new Response(responseBody, {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as unknown as typeof fetch;
}

function requestBody(): URLSearchParams {
  assert.ok(lastRequest, 'fetch must have been called');
  return new URLSearchParams(String(lastRequest!.init.body));
}

beforeEach(() => {
  lastRequest = null;
  fetchCallCount = 0;
  process.env.AMOOT_SMS_TOKEN = TOKEN;
  process.env.AMOOT_SMS_PATTERN_CODE_ID = '12345';
  process.env.AMOOT_SMS_BASE_URL = 'https://portal.amootsms.com/rest';
  process.env.AMOOT_SMS_PATTERN_VALUES = '{code}';
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.AMOOT_SMS_TOKEN;
  delete process.env.AMOOT_SMS_PATTERN_CODE_ID;
  delete process.env.AMOOT_SMS_BASE_URL;
  delete process.env.AMOOT_SMS_PATTERN_VALUES;
});

test('normalizes Iranian mobile numbers to the AmootSMS format', () => {
  assert.equal(normalizeMobileForAmoot('09123456789'), '9123456789');
  assert.equal(normalizeMobileForAmoot('+989123456789'), '9123456789');
  assert.equal(normalizeMobileForAmoot('00989123456789'), '9123456789');
  assert.equal(normalizeMobileForAmoot('9123456789'), '9123456789');
  assert.throws(() => normalizeMobileForAmoot('12345'), AmootSmsError);
});

test('builds order-sensitive pattern values from the template', () => {
  assert.deepEqual(buildPatternValues('123456', 5, '{code}'), ['123456']);
  assert.deepEqual(buildPatternValues('123456', 5, '%code%'), ['123456']);
  assert.deepEqual(buildPatternValues('123456', 5, '{code},{minutes}'), ['123456', '5']);
});

test('sends SendWithPattern request with documented parameters', async () => {
  mockFetch('{"Status":1,"Message":"","Data":[{"Status":1,"MessageID":777,"Mobile":"9123456789"}]}');

  const result = await sendOtpWithPattern({ mobile: '09123456789', code: '123456', ttlMinutes: 5 });

  assert.equal(result.success, true);
  assert.equal(result.messageId, '777');
  assert.equal(lastRequest!.url, 'https://portal.amootsms.com/rest/SendWithPattern');
  assert.equal(lastRequest!.init.method, 'POST');

  const headers = lastRequest!.init.headers as Record<string, string>;
  assert.match(headers['Content-Type'], /application\/x-www-form-urlencoded/);
  assert.equal(headers.Authorization, TOKEN);

  const body = requestBody();
  assert.equal(body.get('Token'), TOKEN);
  assert.equal(body.get('Mobile'), '9123456789');
  assert.equal(body.get('PatternCodeID'), '12345');
  assert.equal(body.get('PatternValues'), '123456');
});

test('uses multiple pattern values in the configured order', async () => {
  process.env.AMOOT_SMS_PATTERN_VALUES = '{code},{minutes}';
  mockFetch('{"Status":1,"Data":[{"Status":1,"MessageID":1}]}');

  await sendOtpWithPattern({ mobile: '09123456789', code: '654321', ttlMinutes: 2 });

  assert.equal(requestBody().get('PatternValues'), '654321,2');
});

test('throws a sanitized error when the provider rejects the message', async () => {
  mockFetch(`{"Status":0,"Message":"اعتبار کافی نیست (${TOKEN})"}`);

  await assert.rejects(
    () => sendOtpWithPattern({ mobile: '09123456789', code: '123456', ttlMinutes: 5 }),
    (err: unknown) => {
      assert.ok(err instanceof AmootSmsError);
      assert.equal(err.code, 'provider');
      assert.match(err.message, /اعتبار کافی نیست/);
      assert.equal(err.message.includes(TOKEN), false, 'token must never leak into errors');
      return true;
    }
  );
});

test('throws on HTTP errors without leaking the token', async () => {
  mockFetch('internal error', 500);

  await assert.rejects(
    () => sendOtpWithPattern({ mobile: '09123456789', code: '123456', ttlMinutes: 5 }),
    (err: unknown) => {
      assert.ok(err instanceof AmootSmsError);
      assert.equal(err.code, 'provider');
      assert.equal(err.message.includes(TOKEN), false);
      return true;
    }
  );
});

test('does not call the provider when configuration is missing', async () => {
  delete process.env.AMOOT_SMS_PATTERN_CODE_ID;
  mockFetch('{"Status":1}');

  await assert.rejects(
    () => sendOtpWithPattern({ mobile: '09123456789', code: '123456', ttlMinutes: 5 }),
    (err: unknown) => {
      assert.ok(err instanceof AmootSmsError);
      assert.equal(err.code, 'config');
      return true;
    }
  );
  assert.equal(fetchCallCount, 0);
});

test('rejects a non-numeric pattern code ID and never reports the token', () => {
  process.env.AMOOT_SMS_PATTERN_CODE_ID = 'C6A2EAD8A66ECEA8EB7296F5845138E127F4C5F1';
  const status = getAmootSmsConfigStatus();
  assert.equal(status.patternCodeIdConfigured, true);
  assert.equal(status.patternCodeIdValid, false);
  assert.equal(status.ready, false);
  assert.equal(JSON.stringify(status).includes(TOKEN), false);
});
