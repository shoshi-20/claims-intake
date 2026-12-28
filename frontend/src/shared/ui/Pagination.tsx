interface PaginationProps {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
}

const Pagination = ({page, pageCount, onPageChange}: PaginationProps) => (
  <div className='pagination'>
    <button type='button' className='btn btn-secondary' disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
      Previous
    </button>
    <span>
      Page {page} of {pageCount}
    </span>
    <button type='button' className='btn btn-secondary' disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}>
      Next
    </button>
  </div>
);

export default Pagination;
