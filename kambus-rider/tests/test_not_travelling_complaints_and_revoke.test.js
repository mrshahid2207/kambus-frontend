const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('Frontend not travelling complaint blocking, poll suppression & revoke limit', () => {
    const studentJs = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/student.js'), 'utf-8');
    const studentHtml = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/student.html'), 'utf-8');

    // 1. Complaint button click must be blocked when student is not travelling today
    assert.match(
        studentJs,
        /function openDriverComplaintModal\s*\(\)\s*\{[\s\S]*?if\s*\(travelStatusKnown\s*&&\s*!studentTravellingToday\)[\s\S]*?You are not travelling today/s,
        'openDriverComplaintModal must block and notify "You are not travelling today"'
    );

    // 2. Complaint submissions must also be guarded
    assert.match(
        studentJs,
        /async function submitDriverComplaint\s*\([^)]*\)\s*\{[\s\S]*?if\s*\(travelStatusKnown\s*&&\s*!studentTravellingToday\)[\s\S]*?You are not travelling today/s,
        'submitDriverComplaint must guard against !studentTravellingToday'
    );
    assert.match(
        studentJs,
        /async function submitOtherDriverComplaint\s*\([^)]*\)\s*\{[\s\S]*?if\s*\(travelStatusKnown\s*&&\s*!studentTravellingToday\)[\s\S]*?You are not travelling today/s,
        'submitOtherDriverComplaint must guard against !studentTravellingToday'
    );
    assert.match(
        studentJs,
        /submitStudentComplaint\s*=\s*async function\s*\([^)]*\)\s*\{[\s\S]*?if\s*\(travelStatusKnown\s*&&\s*!studentTravellingToday\)[\s\S]*?You are not travelling today/s,
        'submitStudentComplaint must guard against !studentTravellingToday'
    );

    // 3. updateTravelStatusUI must update driverComplaintButton and clear polls when not travelling
    assert.match(
        studentJs,
        /complaintBtn\.classList\.add\("opacity-50"\);[\s\S]*?complaintBtn\.title\s*=\s*"You are not travelling today";/s,
        'updateTravelStatusUI must visually dim and set title on driverComplaintButton when not travelling'
    );

    // 4. Polls must not come / be displayed when student not travelling
    assert.match(
        studentJs,
        /function checkDriverComplaintPoll\s*\(\)\s*\{\s*if\s*\(travelStatusKnown\s*&&\s*!studentTravellingToday\)\s*return;/s,
        'checkDriverComplaintPoll must return early when student is not travelling'
    );
    assert.match(
        studentJs,
        /function showDriverComplaintAlert\s*\([^)]*\)\s*\{[\s\S]*?if\s*\(travelStatusKnown\s*&&\s*!studentTravellingToday\)\s*return;/s,
        'showDriverComplaintAlert must return early when student is not travelling'
    );

    // 5. student.html UI must enforce can_revoke and show weekly limit hint
    assert.match(
        studentHtml,
        /id="notTravellingRevokeLimitHint"/,
        'student.html must contain notTravellingRevokeLimitHint'
    );
    assert.match(
        studentHtml,
        /const canRevoke = currentTravelStatusData\.can_revoke !== false;[\s\S]*?btnResume\.disabled = true;[\s\S]*?limitHint\.classList\.remove\("hidden"\);/s,
        'student.html must disable btnResumeTravelling and reveal limitHint when canRevoke is false'
    );
    assert.match(
        studentHtml,
        /if\s*\(currentTravelStatusData\s*&&\s*currentTravelStatusData\.can_revoke === false\)[\s\S]*?Only 1 revoke allowed per week/s,
        'confirmResumeTravelling must guard against can_revoke === false'
    );
});
