// Server text must be escaped before it reaches innerHTML / popup HTML.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const assets = path.join(__dirname, '..', 'app/src/main/assets');
const student = fs.readFileSync(path.join(assets, 'student.js'), 'utf8');
const parent = fs.readFileSync(path.join(assets, 'parent.js'), 'utf8');

test('no "helper missing → render raw" fallbacks', () => {
    assert.ok(!/typeof escapeHtml/.test(student), 'student.js still guards escapeHtml with typeof');
    assert.ok(!/typeof escapeHtml/.test(parent), 'parent.js still guards escapeHtml with typeof');
    assert.ok(/^function escapeHtml\(str\) \{/m.test(student), 'student.js must define escapeHtml unconditionally');
});

test('student.js escapeHtml escapes markup', () => {
    const vm = require('vm');
    const m = student.match(/^function escapeHtml\(str\) \{[\s\S]*?\n\}/m);
    const ctx = {};
    vm.runInNewContext(`${m[0]}\nthis.escapeHtml = escapeHtml;`, ctx);
    const { escapeHtml } = ctx;
    assert.strictEqual(escapeHtml(`<b onclick="x('1')">`), '&lt;b onclick=&quot;x(&#039;1&#039;)&quot;&gt;');
});

test('student.js renders stop names, reasons and admin notes escaped', () => {
    for (const raw of ['${COLLEGE_LOCATION.name}', 'line-height:1.3;">${assignedStop.name}', '${data.reason}', '${data.admin_notes}',
        '${data.morning_stop_name}', '${data.evening_stop_name}', '${data.target_bus_number}',
        '${candidate.bus_number}', '${s.name}', '${b.bus_number}', '<span>${timeStr}</span>', '${replyTimeStr}</span>']) {
        assert.ok(!student.includes(raw), `student.js still interpolates ${raw} raw`);
    }
});
