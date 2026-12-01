import { useLocation } from 'react-router-dom';

const ROUTE_DETAILS = [
  { match: path => path === '/', title: 'Dashboard', message: 'Loading your restaurant overview…', layout: 'dashboard' },
  { match: path => path.startsWith('/sales'), title: 'Sales Tracking', message: 'Loading sales records…', layout: 'dashboard' },
  { match: path => path.startsWith('/attendance') || path.startsWith('/my-attendance'), title: 'Attendance', message: 'Loading the selected attendance period…', layout: 'table' },
  { match: path => path.startsWith('/payroll'), title: 'Payroll', message: 'Loading payroll for the selected period…', layout: 'table' },
  { match: path => path.startsWith('/my-payslips'), title: 'Payslips', message: 'Loading your latest payslips…', layout: 'table' },
  { match: path => path.startsWith('/accounting/pnl'), title: 'Profit & Loss', message: 'Loading the selected report period…', layout: 'report' },
  { match: path => path.startsWith('/accounting/reconcile'), title: 'Reconcile', message: 'Loading account activity…', layout: 'table' },
  { match: path => path.startsWith('/accounting/accounts'), title: 'Chart of Accounts', message: 'Loading account categories…', layout: 'table' },
  { match: path => path.startsWith('/accounting'), title: 'Accounting', message: 'Loading accounting entries…', layout: 'table' },
  { match: path => path.startsWith('/inventory'), title: 'Inventory', message: 'Loading inventory records…', layout: 'table' },
  { match: path => path.startsWith('/costing'), title: 'Costing Analysis', message: 'Loading recipes and costs…', layout: 'dashboard' },
  { match: path => path.startsWith('/settings/backup'), title: 'Data Backup', message: 'Loading verified backups…', layout: 'report' },
  { match: path => path.startsWith('/settings/users'), title: 'User Management', message: 'Loading users and invitations…', layout: 'table' },
];

function routeLoadingDetails(pathname = '/') {
  return ROUTE_DETAILS.find(route => route.match(pathname)) || {
    title: 'D’Luca',
    message: 'Loading page…',
    layout: 'report',
  };
}

function LoadingRows() {
  return <div className="route-loading-rows" aria-hidden="true">
    {Array.from({ length: 5 }, (_, index) => <div className="route-loading-row" key={index}>
      <span className="route-loading-cell route-loading-cell--date" />
      <span className="route-loading-cell route-loading-cell--main" />
      <span className="route-loading-cell route-loading-cell--amount" />
    </div>)}
  </div>;
}

export default function RouteLoading() {
  const { pathname } = useLocation();
  const details = routeLoadingDetails(pathname);
  const showSummary = details.layout !== 'table';

  return <section className={`page-loading page-loading--${details.layout}`} role="status" aria-live="polite" aria-busy="true">
    <header className="route-loading-header">
      <div>
        <div className="page-title">{details.title}</div>
        <div className="page-subtitle">{details.message}</div>
      </div>
      <span className="route-loading-progress" aria-hidden="true" />
    </header>
    <div className="route-loading-body">
      <p className="route-loading-status">{details.message}</p>
      {showSummary && <div className="route-loading-summary" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => <div className="route-loading-summary-card" key={index}>
          <span className="route-loading-line route-loading-line--short" />
          <span className="route-loading-line route-loading-line--value" />
        </div>)}
      </div>}
      <div className="route-loading-panel" aria-hidden="true">
        <div className="route-loading-panel-heading">
          <span className="route-loading-line route-loading-line--heading" />
          <span className="route-loading-line route-loading-line--short" />
        </div>
        <LoadingRows />
      </div>
    </div>
  </section>;
}
