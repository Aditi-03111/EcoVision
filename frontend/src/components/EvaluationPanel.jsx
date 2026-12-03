import React, { useState } from 'react';
import { BarChart3, Download, CheckCircle2, XCircle, AlertCircle } from 'lucide-react';

export function EvaluationPanel({
  evaluation,
  goldExportResult,
  onExportGoldDataset,
  onRefreshEvaluation
}) {
  const [exporting, setExporting] = useState(false);

  async function handleExport() {
    setExporting(true);
    try {
      await onExportGoldDataset();
    } finally {
      setExporting(false);
    }
  }

  const baseline = evaluation?.detectorComparison?.baseline;
  const finetuned = evaluation?.detectorComparison?.finetuned;
  const reid = evaluation?.reidMetrics;
  const cm = evaluation?.confusionMatrix;
  const perClass = evaluation?.perClass || {};
  const cameras = evaluation?.falsePositivesPerCamera || [];
  const breakdown = evaluation?.reviewBreakdown || {};

  const maxCell = cm?.matrix
    ? Math.max(1, ...cm.matrix.flat())
    : 1;

  return (
    <section className="eval-panel">
      {/* Top Action & Gold Dataset Feedback Bar */}
      <div className="eval-gold-bar">
        <div>
          <div className="eval-bar-title">
            <BarChart3 size={16} className="text-emerald-400" />
            <strong>Evaluation &amp; Gold Dataset Feedback Loop</strong>
          </div>
          <p className="eval-bar-sub">
            Reviewer labels: <strong>{breakdown.confirmed ?? 0}</strong> Confirmed ·{' '}
            <strong>{breakdown.rejected ?? 0}</strong> Rejected (hard negatives) ·{' '}
            <strong>{breakdown.pending ?? 0}</strong> Pending
          </p>
        </div>
        <div className="eval-bar-actions">
          {onRefreshEvaluation && (
            <button type="button" onClick={onRefreshEvaluation} className="profile-btn">
              Refresh Metrics
            </button>
          )}
          <button
            type="button"
            disabled={exporting}
            onClick={handleExport}
            className="profile-btn confirm"
          >
            <Download size={14} />
            {exporting ? 'Exporting Gold Dataset...' : 'Export Gold Dataset (YOLO + ReID Crops)'}
          </button>
        </div>
      </div>

      {goldExportResult?.summary && (
        <div className="gold-export-banner">
          <CheckCircle2 size={16} className="text-emerald-400" />
          <span>
            Exported <strong>{goldExportResult.summary.totalEligibleEvents}</strong> reviewed events
            ({goldExportResult.summary.confirmedEvents} confirmed, {goldExportResult.summary.rejectedEvents} rejected) →{' '}
            <strong>{goldExportResult.summary.totalYoloBoxes}</strong> YOLO boxes &amp;{' '}
            <strong>{goldExportResult.summary.reidCropsSavedOnDisk}</strong> ReID crops saved to{' '}
            <code>{goldExportResult.outputDir}</code>
          </span>
        </div>
      )}

      {/* Baseline vs Fine-Tuned Comparison */}
      <div className="eval-grid-2">
        <div className="eval-card">
          <h3>Detector Comparison (Baseline vs. Fine-Tuned)</h3>
          <table className="eval-table">
            <thead>
              <tr>
                <th>Model</th>
                <th>Precision</th>
                <th>Recall</th>
                <th>mAP@50</th>
                <th>mAP@50-95</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Baseline (COCO yolov8n)</td>
                <td>{baseline ? baseline.precision.toFixed(3) : '—'}</td>
                <td>{baseline ? baseline.recall.toFixed(3) : '—'}</td>
                <td>{baseline ? baseline.mAP50.toFixed(3) : '—'}</td>
                <td>{baseline ? baseline.mAP50_95.toFixed(3) : '—'}</td>
              </tr>
              <tr>
                <td>Fine-Tuned (Wildlife)</td>
                <td>{finetuned ? finetuned.precision.toFixed(3) : 'Pending training'}</td>
                <td>{finetuned ? finetuned.recall.toFixed(3) : '—'}</td>
                <td>{finetuned ? finetuned.mAP50.toFixed(3) : '—'}</td>
                <td>{finetuned ? finetuned.mAP50_95.toFixed(3) : '—'}</td>
              </tr>
            </tbody>
          </table>
          {!baseline && (
            <p className="eval-hint">
              <AlertCircle size={13} /> Run <code>ml/training/evaluate_yolo.py</code> to populate benchmark report JSON; live review metrics are shown below.
            </p>
          )}
        </div>

        <div className="eval-card">
          <h3>ReID Benchmark (ResNet-50 512-dim)</h3>
          {reid ? (
            <div className="reid-kpi-row">
              <div className="reid-kpi"><span>Rank-1</span><strong>{(reid.rank1 * 100).toFixed(1)}%</strong></div>
              <div className="reid-kpi"><span>Rank-5</span><strong>{(reid.rank5 * 100).toFixed(1)}%</strong></div>
              <div className="reid-kpi"><span>mAP</span><strong>{(reid.mAP * 100).toFixed(1)}%</strong></div>
            </div>
          ) : (
            <p className="eval-hint">
              <AlertCircle size={13} /> Run <code>ml/reid/evaluate_reid.py</code> to generate <code>ml/reid/eval_report.json</code>.
            </p>
          )}
        </div>
      </div>

      {/* Per-Class AP & False Positives per Camera */}
      <div className="eval-grid-2">
        <div className="eval-card">
          <h3>Per-Class AP &amp; Precision</h3>
          <table className="eval-table">
            <thead>
              <tr>
                <th>Class</th>
                <th>Preds</th>
                <th>Precision</th>
                <th>mAP@50</th>
                <th>mAP@50-95</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(perClass).map(([clsName, stats]) => (
                <tr key={clsName}>
                  <td className="capitalize">{clsName}</td>
                  <td>{stats.predictions ?? 0}</td>
                  <td>{(stats.precision ?? 0).toFixed(2)}</td>
                  <td>{(stats.mAP50 ?? 0).toFixed(2)}</td>
                  <td>{(stats.mAP50_95 ?? 0).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="eval-card">
          <h3>False Positives per Camera</h3>
          <table className="eval-table">
            <thead>
              <tr>
                <th>Camera / Sector</th>
                <th>Events</th>
                <th>Confirmed</th>
                <th>Rejected (FP)</th>
                <th>FP Rate</th>
              </tr>
            </thead>
            <tbody>
              {cameras.map((cam) => (
                <tr key={cam.camera}>
                  <td>{cam.camera}</td>
                  <td>{cam.totalEvents}</td>
                  <td className="text-emerald-400">{cam.confirmed}</td>
                  <td className="text-rose-400">{cam.rejected}</td>
                  <td>{(cam.falsePositiveRate * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confusion Matrix */}
      {cm && (
        <div className="eval-card">
          <h3>Confusion Matrix ({cm.source === 'live_review_feedback' ? 'Live Reviewer Feedback' : 'Benchmark Split'})</h3>
          <div className="cm-scroll">
            <table className="cm-table">
              <thead>
                <tr>
                  <th>GT \ Pred</th>
                  {cm.labels.map((lbl) => (
                    <th key={lbl}>{lbl}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cm.matrix.map((row, rIdx) => (
                  <tr key={cm.labels[rIdx]}>
                    <th>{cm.labels[rIdx]}</th>
                    {row.map((val, cIdx) => {
                      const intensity = val > 0 ? Math.min(0.85, 0.18 + (val / maxCell) * 0.67) : 0;
                      const isDiag = rIdx === cIdx;
                      const bg = val === 0
                        ? 'transparent'
                        : isDiag
                        ? `rgba(16, 185, 129, ${intensity})`
                        : `rgba(239, 68, 68, ${intensity})`;
                      return (
                        <td key={`${rIdx}-${cIdx}`} style={{ backgroundColor: bg }}>
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
