import type { AdminBulkImport } from '../../../../shared/src/types/practice';

function csvCell(value: string | number | undefined) {
  const text = String(value ?? '');
  const safe = /^\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function importResultsCsv(result: AdminBulkImport) {
  const rows = [
    ...result.success.map(({ row, email, name, temporaryPassword }) => ({
      row, cells: [row, name, email, 'Created', temporaryPassword, ''],
    })),
    ...result.failed.map(({ row, email, error }) => ({ row, cells: [row, '', email, 'Failed', '', error] })),
  ].sort((a, b) => a.row - b.row);
  return 'row,name,email,status,temporaryPassword,error\r\n' +
    rows.map(({ cells }) => cells.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
