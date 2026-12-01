// Page only the rendered list. Calculate financial totals before slicing.
export function getListPage(rows, requestedPage = 1, pageSize = 50) {
  const size = Number.isFinite(pageSize) ? Math.max(1, Math.min(100, Math.trunc(pageSize))) : 50;
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.max(1, Math.min(pageCount, Number.isFinite(requestedPage) ? Math.trunc(requestedPage) : 1));
  const offset = (page - 1) * size;
  return { rows: rows.slice(offset, offset + size), page, pageCount, total: rows.length,
    start: rows.length ? offset + 1 : 0, end: Math.min(offset + size, rows.length) };
}
