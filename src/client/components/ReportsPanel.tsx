import { FileText, ScrollText } from 'lucide-react';

export interface ReportItem {
  id: string;
  title: string;
  body: string;
  createdAt?: string;
}

interface ReportsPanelProps {
  reports: ReportItem[];
}

export function ReportsPanel({ reports }: ReportsPanelProps) {
  return (
    <section className="panel reports-panel" aria-label="汇总报告">
      <div className="panel-heading">
        <span className="panel-heading__kicker">
          <FileText aria-hidden="true" size={16} />
          INTEL BRIEF
        </span>
        <h2>汇总报告</h2>
      </div>

      {reports.length === 0 ? (
        <div className="brief-empty" role="status">
          暂无报告
        </div>
      ) : (
        <div className="brief-list">
          {reports.map((report) => (
            <article className="brief-card" key={report.id}>
              <div className="brief-card__header">
                <ScrollText aria-hidden="true" size={18} />
                <div>
                  <h3>{report.title}</h3>
                  {report.createdAt ? <time dateTime={report.createdAt}>{report.createdAt}</time> : null}
                </div>
              </div>
              <p>{report.body}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
