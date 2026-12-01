import { useState } from 'react';
import { getListPage } from './listPagination';
export function useListPage(rows, scope, size = 50) {
  const [position, setPosition] = useState({ scope, page: 1 });
  const pagination = getListPage(rows, position.scope === scope ? position.page : 1, size);
  // Update our own state before paint when filters change or rows shrink.
  // Remembering the new scope prevents a return to All restoring an old page.
  if (position.scope !== scope || position.page !== pagination.page) {
    setPosition({ scope, page: pagination.page });
  }
  return [pagination, page => setPosition({ scope, page })];
}
