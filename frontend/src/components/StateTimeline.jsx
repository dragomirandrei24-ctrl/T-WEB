const STANDARD_STEPS = ['CREATED', 'RESERVED', 'CONFIRMED', 'SHIPPED', 'DELIVERED'];

export function StateTimeline({ currentStatus, stateHistory = [] }) {
  const isFailedOrCancelled = currentStatus === 'CANCELLED' || currentStatus === 'FAILED';

  const getStepIndex = (status) => STANDARD_STEPS.indexOf(status);
  const currentIndex = getStepIndex(currentStatus);

  return (
    <div style={{ margin: '1.5rem 0' }}>
      <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--gray-700)', marginBottom: '0.75rem' }}>
        Workflow Lifecycle Tracker (STA Engine)
      </div>

      <div className="timeline">
        {STANDARD_STEPS.map((step, idx) => {
          let nodeClass = 'step-node';
          if (!isFailedOrCancelled) {
            if (idx < currentIndex) nodeClass += ' completed';
            else if (idx === currentIndex) nodeClass += ' active';
          } else {
            // For failed/cancelled, highlight the steps it passed through before failing
            const reachedInHistory = stateHistory.some((h) => h.toState === step);
            if (reachedInHistory) nodeClass += ' completed';
          }

          return (
            <div key={step} className="timeline-step">
              <div className={nodeClass}>
                {idx < currentIndex && !isFailedOrCancelled ? '✓' : idx + 1}
              </div>
              <span className="step-label">{step}</span>
            </div>
          );
        })}
      </div>

      {isFailedOrCancelled && (
        <div style={{
          marginTop: '0.75rem',
          padding: '0.5rem 0.75rem',
          borderRadius: '6px',
          background: currentStatus === 'FAILED' ? 'var(--danger-light)' : 'var(--gray-200)',
          color: currentStatus === 'FAILED' ? 'var(--danger)' : 'var(--gray-700)',
          fontSize: '0.85rem',
          fontWeight: 600,
          textAlign: 'center'
        }}>
          Order Terminated with status: {currentStatus}
          {stateHistory.some((h) => h.toState === 'RESERVED') ? ' (Inventory Restocked)' : ''}
        </div>
      )}
    </div>
  );
}
