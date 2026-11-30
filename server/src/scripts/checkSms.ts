// بررسی وضعیت تنظیمات AmootSMS بدون افشای توکن
// اجرا: npm run sms:check -w server
import 'dotenv/config';
import { getAmootSmsConfigStatus } from '../utils/sms.js';

const status = getAmootSmsConfigStatus();

console.log('AmootSMS configuration status');
console.log('------------------------------');
console.log(`OTP_MODE                  : ${process.env.OTP_MODE || 'console'}`);
console.log(`AUTH_MODE                 : ${process.env.AUTH_MODE || 'otp'}`);
console.log(`AMOOT_SMS_TOKEN           : ${status.tokenConfigured ? 'set' : 'MISSING'}`);
console.log(
  `AMOOT_SMS_PATTERN_CODE_ID : ${
    status.patternCodeIdConfigured ? (status.patternCodeIdValid ? 'set (numeric)' : 'set (INVALID: must be numeric)') : 'MISSING'
  }`
);
console.log(`AMOOT_SMS_BASE_URL        : ${status.baseUrl}`);
console.log(`AMOOT_SMS_PATTERN_VALUES  : ${status.valuesTemplate}`);
console.log(`Ready for real SMS        : ${status.ready ? 'yes' : 'no'}`);

if (!status.ready) {
  process.exitCode = 1;
}
