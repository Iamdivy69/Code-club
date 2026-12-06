import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

const dependencies = {
  '../../app/api': `
    export const api = { get: async () => ({ data: null }), post: async () => ({ data: null }), patch: async () => ({ data: null }), delete: async () => ({ data: null }) };
    export const errorMessage = (_error, fallback) => fallback;
  `,
  '../../ui/Badge': `
    export const Badge = ({ children }) => <span>{children}</span>;
    export const DifficultyBadge = ({ difficulty }) => <span>{difficulty}</span>;
  `,
  '../../ui/Button': 'export const Button = ({ children, ...props }) => <button type="button" {...props}>{children}</button>;',
  '../../ui/Dialog': 'export const Dialog = ({ children }) => <div>{children}</div>;',
  '../../ui/IconButton': 'export const IconButton = ({ label, children }) => <button type="button" aria-label={label}>{children}</button>;',
  '../../ui/States': 'export const EmptyState = ({ title }) => <p>{title}</p>;',
  '../platform/resource': `
    export const useResource = (path) => ({ data: fixture.responses[path], error: '', reload() {} });
  `,
  '../admin/controls': `
    export const SectionHeader = ({ title }) => <h1>{title}</h1>;
    export const AdminForm = ({ children, title, submit }) => <form>{title && <h2>{title}</h2>}{children}<button type="submit">{submit}</button></form>;
  `,
  './roadmap.css': '',
};

const buildResult = await build({
  stdin: { contents: `export { default as AdminRoadmap } from './AdminRoadmap';`,
    resolveDir: fileURLToPath(new URL('../src/features/roadmap/', import.meta.url)), loader: 'tsx' },
  bundle: true, write: false, platform: 'node', packages: 'external', format: 'cjs', jsx: 'automatic',
  loader: { '.js': 'jsx' },
  plugins: [{ name: 'admin-roadmap-dependencies', setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) => Object.hasOwn(dependencies, path) ? { path, namespace: 'fixture' } : undefined);
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: dependencies[path], loader: 'jsx',
      resolveDir: fileURLToPath(new URL('../src/features/roadmap/', import.meta.url)) }));
  } }],
});

const require = createRequire(import.meta.url);
function component(fixture) {
  const module = { exports: {} };
  runInNewContext(buildResult.outputFiles[0].text, { module, require, fixture });
  return module.exports.AdminRoadmap;
}

test('the admin roadmap editor renders chapters, ordered problems and the add form', () => {
  const base = '/practice/admin/roadmap';
  const AdminRoadmap = component({ responses: {
    [base]: { canReorderChapters: true, chapters: [
      { id: 'chapter-1', title: 'Arrays', order: 1, totalProblems: 2, problems: [
        { id: 'item-1', order: 1, chapterId: 'chapter-1', problem: { id: 'problem-1', slug: 'two-sum', title: 'Two Sum', topic: 'Arrays', difficulty: 'EASY' } },
        { id: 'item-2', order: 2, chapterId: 'chapter-1', problem: { id: 'problem-2', slug: 'binary-search', title: 'Binary Search', topic: 'Searching', difficulty: 'MEDIUM' } },
      ] },
    ] },
    [base + '/problem-options?q=']: { problems: [
      { id: 'problem-3', slug: 'merge-intervals', title: 'Merge Intervals', topic: 'Arrays', difficulty: 'MEDIUM' },
    ] },
  } });
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(AdminRoadmap)));
  assert.match(html, /data-testid="admin-roadmap"/);
  assert.match(html, /Roadmap editor/);
  assert.match(html, /<h3>Arrays<\/h3>/);
  assert.match(html, /Two Sum/);
  assert.match(html, /Binary Search/);
  assert.match(html, /aria-label="Remove Two Sum"/);
  assert.match(html, /Add a roadmap problem/);
  assert.match(html, /Merge Intervals \(Arrays\)/);
});
