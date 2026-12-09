const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../portal-config.js'), 'utf8');
const teacherUrl = 'https://nguyendoan30.github.io/thpt/teacher-site/';

function portal(location, destination) {
  const window = { location: new URL(location) };
  vm.runInNewContext(source, { window, URL });
  if (destination !== undefined) window.SCHOOL_PORTAL_CONFIG.teacherUrl = destination;
  return window.schoolTeacherPortalUrl();
}

test('published teacher URL works from the management root and legacy link', () => {
  for (const page of ['https://nguyendoan30.github.io/thpt/', 'https://nguyendoan30.github.io/thpt/index.html', 'https://nguyendoan30.github.io/thpt/teacher.html']) {
    assert.equal(portal(page), teacherUrl);
  }
});

test('same-origin routing rejects management, student and self destinations', () => {
  const page = 'https://nguyendoan30.github.io/thpt/teacher.html';
  for (const destination of ['https://nguyendoan30.github.io/thpt/', 'https://nguyendoan30.github.io/thpt/index.html', page, 'https://nguyendoan30.github.io/thpt/student-site/', 'https://nguyendoan30.github.io/thpt/teacher-site/../']) {
    assert.equal(portal(page, destination), null, destination);
  }
});

test('teacher directory resolution also supports a custom-domain root', () => {
  assert.equal(portal('https://school.example/teacher.html', 'https://school.example/teacher-site/'), 'https://school.example/teacher-site/');
});

test('separate HTTPS hosting remains supported', () => {
  assert.equal(portal('http://localhost:8765/teacher.html'), teacherUrl);
  assert.equal(portal('https://school.example/', 'https://teachers.example/'), 'https://teachers.example/');
});

test('invalid addresses, credentials and non-HTTPS URLs are rejected', () => {
  for (const destination of ['not a URL', '/teacher-site/', 'javascript:alert(1)', 'http://teachers.example/', 'https://user:secret@teachers.example/']) {
    assert.equal(portal('https://nguyendoan30.github.io/thpt/', destination), null, destination);
  }
});

