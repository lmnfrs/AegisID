import { Fragment } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { ICONS } from '../../lib/icons';

interface AdminPaginationProps {
  windowPages?: boolean;
  totalItems: number;
  page: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}

export default function AdminPagination({
  windowPages = false,
  totalItems,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: AdminPaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pages = windowPages && totalPages > 7
    ? [...new Set([1, Math.max(2, currentPage - 1), currentPage, Math.min(totalPages - 1, currentPage + 1), totalPages])].sort((a, b) => a - b)
    : Array.from({ length: totalPages }, (_, i) => i + 1);

  return (
    <div className="admin-pagination">
      <div className="row" style={{ gap: 'var(--space-2)', fontSize: '13px', color: 'var(--fg-muted)' }}>
        <label className="filter-control">
          <select
            aria-label="Rows per page"
            value={pageSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              onPageChange(1);
            }}
          >
            <option value={5}>5</option>
            <option value={10}>10</option>
            <option value={20}>20</option>
          </select>
        </label>
        <span>Total: {totalItems} items</span>
      </div>

      <div className="admin-pagination__pages" role="navigation" aria-label="Pagination">
        <button
          type="button"
          className="page-btn"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <FontAwesomeIcon icon={ICONS.arrowLeft} />
          <span>Previous</span>
        </button>

        {pages.map((p, index) => (
          <Fragment key={p}>
            {index > 0 && p - pages[index - 1] > 1 && <span aria-hidden="true">…</span>}
            <button
              type="button"
              className={`page-btn ${p === page ? 'page-btn--active' : ''}`}
              aria-current={p === page ? 'page' : undefined}
              onClick={() => onPageChange(p)}
            >
              {p}
            </button>
          </Fragment>
        ))}

        <button
          type="button"
          className="page-btn"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          <span>Next</span>
          <FontAwesomeIcon icon={ICONS.arrowRight} />
        </button>
      </div>
    </div>
  );
}
