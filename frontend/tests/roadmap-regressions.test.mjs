import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const dependencies = {
  '../../app/session': 'export const useSession = () => ({ user: { role: fixture.role } });',
  '../platform/resource': `
    export const useResource = (path) => ({ data: fixture.responses[path], error: '', reload() {} });
    export const slugUrl = (slug) => '/practice/solve/' + encodeURIComponent(slug);
  `,
  '../practice/Catalogue': 'export const DifficultyBadge = ({ difficulty }) => difficulty;',
  './roadmap.css': '',
};
const buildResult = await build({
  stdin: { contents: `
    export { default as RoadmapPage, RoadmapWidget } from './Roadmap';
    export { default as TeacherRoadmap } from './TeacherRoadmap';
  `, resolveDir: fileURLToPath(new URL('../src/features/roadmap/', import.meta.url)), loader: 'tsx' },
  bundle: true, write: false, platform: 'node', packages: 'external', format: 'cjs', jsx: 'automatic',
  plugins: [{ name: 'roadmap-dependencies', setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) => Object.hasOwn(dependencies, path) ? { path, namespace: 'fixture' } : undefined);
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: dependencies[path] }));
  } }],
});

const require = createRequire(import.meta.url);
function components(fixture) {
  const module = { exports: {} };
  runInNewContext(buildResult.outputFiles[0].text, { module, require, fixture });
  return module.exports;
}

function render(element, path = '/') {
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, element));
}

const item = { id: 'practice-item', problem: { slug: 'binary-search' }, title: 'Binary Search', difficulty: 'EASY', myStatus: 'ATTEMPTED' };
const roadmap = {
  next: { chapterId: 'search', id: item.id, slug: item.problem.slug, title: item.title },
  chapters: [
    { id: 'arrays', title: 'Arrays', solvedCount: 1, totalProblems: 1, problems: [{ ...item, id: 'array-item', title: 'Two Sum', problem: { slug: 'two-sum' }, myStatus: 'SOLVED' }] },
    { id: 'search', title: 'Search', solvedCount: 0, totalProblems: 1, problems: [item] },
  ],
};

test('the student roadmap opens the chapter to resume and links to the judged problem', () => {
  const { RoadmapPage } = components({ role: 'STUDENT', responses: { '/practice/roadmap': roadmap } });
  const html = render(createElement(RoadmapPage));
  assert.match(html, /href="\/practice\/solve\/binary-search"[^>]*>Continue with Binary Search/);
  assert.match(html, /<details open=""><summary>.*?Search/);
  assert.match(html, /data-status="ATTEMPTED">Attempted/);
  assert.match(html, /data-status="SOLVED">Solved/);
  assert.match(html, /aria-label="Overall roadmap completion"/);
});

test('the dashboard widget uses the roadmap stats and preserves the resume link', () => {
  const { RoadmapWidget } = components({ responses: { '/practice/roadmap/stats': {
    solved: 1, total: 2, percentage: 50, streak: { current: 1 }, next: roadmap.next,
  } } });
  const html = render(createElement(RoadmapWidget));
  assert.match(html, /50% complete/);
  assert.match(html, /Current streak 1 day/);
  assert.match(html, /href="\/practice\/roadmap"[^>]*>Open roadmap/);
  assert.match(html, /href="\/practice\/solve\/binary-search"[^>]*>Continue with Binary Search/);
});

test('the teacher class matrix links to a student report with read-only problem statuses', () => {
  const path = '/practice/roadmap/classes/class-id';
  const reportPath = path + '/students/student-id';
  const student = { id: 'student-id', name: 'Learner', registerNumber: '001' };
  const cohort = { id: 'class-id', name: 'Algorithms' };
  const { TeacherRoadmap } = components({ role: 'TEACHER', responses: {
    [path + '?page=1']: { cohort, chapters: [{ id: 'search', title: 'Search', total: 1 }],
      students: [{ ...student, chapters: [{ id: 'search', solved: 0, total: 1 }] }], pagination: { totalPages: 1 } },
    [reportPath]: { cohort, student, roadmap, stats: { solved: 1, total: 2 } },
  } });
  const page = pattern => createElement(Routes, null, createElement(Route, { path: pattern, element: createElement(TeacherRoadmap) }));
  const classHtml = render(page('/practice/roadmap/classes/:id'), path);
  assert.match(classHtml, /Problems solved in each chapter/);
  assert.match(classHtml, /href="\/practice\/roadmap\/classes\/class-id\/students\/student-id"[^>]*>Learner/);
  const reportHtml = render(page('/practice/roadmap/classes/:id/students/:studentId'), reportPath);
  assert.match(reportHtml, /Learner roadmap progress/);
  assert.match(reportHtml, /<span>Binary Search<\/span>/);
  assert.doesNotMatch(reportHtml, /\/practice\/solve\//);
});
