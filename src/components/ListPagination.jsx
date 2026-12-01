import './ListPagination.css';
export default function ListPagination({ pagination: { page, pageCount, total, start, end }, onPageChange, label, disabled = false }) {
  return <nav className="list-pagination" aria-label={label}>
    <span role="status">{start}–{end} of {total.toLocaleString()} · Page {page} of {pageCount.toLocaleString()}</span>
    <div>
      <button type="button" aria-label={`${label}: first page`} disabled={disabled || page === 1} onClick={() => onPageChange(1)}>First</button>
      <button type="button" aria-label={`${label}: previous page`} disabled={disabled || page === 1} onClick={() => onPageChange(page - 1)}>Previous</button>
      <button type="button" aria-label={`${label}: next page`} disabled={disabled || page === pageCount} onClick={() => onPageChange(page + 1)}>Next</button>
      <button type="button" aria-label={`${label}: last page`} disabled={disabled || page === pageCount} onClick={() => onPageChange(pageCount)}>Last</button>
    </div>
  </nav>;
}
