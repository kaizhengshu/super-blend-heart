import assert from 'node:assert/strict';
import { cronHuman, cronHint } from '../../bh-web/src/composables/useBatchTopic.js';
for (let hour = 0; hour < 24; hour++) {
  for (const minute of [0, 15, 59]) {
    const schedule = `${minute} ${hour} * * *`;
    const expected = `每天 ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    assert.equal(cronHuman(schedule), expected);
    assert.equal(cronHint(schedule), expected);
  }
}
assert.equal(cronHuman('0 8 * * 3'), '每周三 08:00');
assert.equal(cronHuman(' 0   5 * * * '), '每天 05:00');
assert.equal(cronHuman('@daily'), '每天 00:00');
assert.equal(cronHuman('0 25 * * *'), '0 25 * * *');
assert.equal(cronHuman(''), '');
for (const schedule of ['*/30 * * * *', '0 9 * * 1-5', '0 8,17 * JAN MON']) {
  assert.notEqual(cronHuman(schedule), schedule);
}
console.log('cron human: all checks passed');
