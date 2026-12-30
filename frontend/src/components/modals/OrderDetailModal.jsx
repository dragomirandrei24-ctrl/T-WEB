import { useState, useEffect } from 'react';
import { api } from '../../api/client.js';
import { StateBadge } from '../StateBadge.jsx';
import { StateTimeline } from '../StateTimeline.jsx';

export function OrderDetailModal({ order, user, onClose, onOrderUpdated }) {
  const [transitioning, setTransitioning] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setError(null);
  }, [order?.id, order?.status]);

  useEffect(() => {
    if (!order) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !transitioning) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [order, transitioning, onClose]);

  if (!order) return null;

  const handleTransition = async (targetState, reason) => {
    try {
      setTransitioning(true);
      setError(null);
      const res = await api.post(`/orders/${order.id}/transitions`, {
        targetState,
        reason
      });
      if (onOrderUpdated) {
        onOrderUpdated(res.order);
      }
    } catch (err) {
      setError(err.message || 'Transition failed');
    } finally {
      setTransitioning(false);
    }
  };

  const isCustomer = user?.role === 'customer';
  const isSeller = user?.role === 'seller';
  const isAdmin = user?.role === 'admin';
  const sortedHistory = [...(order.stateHistory || [])].sort(
    (a, b) => new Date(a.createdAt) - new Date(b.createdAt)
  );

  return (
    <div className="modal-overlay" onClick={() => { if (!transitioning) onClose(); }}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--gray-200)', paddingBottom: '1rem', marginBottom: '1.25rem' }}>
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 700 }}>
              Order {order.orderNumber}
            </h2>
            <div style={{ fontSize: '0.8rem', color: 'var(--gray-500)', marginTop: '0.2rem' }}>
              Placed on {new Date(order.createdAt).toLocaleString()}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <StateBadge status={order.status} />
            <button onClick={onClose} disabled={transitioning} className="btn btn-secondary btn-sm" style={{ padding: '0.2rem 0.5rem' }}>
              ✕
            </button>
          </div>
        </div>

        {error && (
          <div style={{ padding: '0.75rem', background: 'var(--danger-light)', color: 'var(--danger)', borderRadius: 'var(--radius)', marginBottom: '1rem', fontSize: '0.85rem' }}>
            {error}
          </div>
        )}

        {/* Visual Lifecycle State Machine Tracker */}
        <StateTimeline currentStatus={order.status} stateHistory={sortedHistory} />

        {/* Order Details Grid */}
        <div className="order-meta-grid">
          <div>
            <span style={{ color: 'var(--gray-500)', display: 'block' }}>Customer</span>
            <strong>
              {order.customer?.fullName || 'Customer'}
              {order.customer?.email ? ` (${order.customer.email})` : ''}
            </strong>
          </div>
          <div>
            <span style={{ color: 'var(--gray-500)', display: 'block' }}>Shipping Address</span>
            <strong>{order.shippingAddress}</strong>
          </div>
          <div>
            <span style={{ color: 'var(--gray-500)', display: 'block' }}>External Fulfillment ID</span>
            <strong>{order.externalFulfillmentId || 'Awaiting Supplier Response'}</strong>
          </div>
          <div>
            <span style={{ color: 'var(--gray-500)', display: 'block' }}>Carrier Tracking Number</span>
            <strong>{order.trackingNumber || 'Not Yet Dispatched'}</strong>
          </div>
        </div>

        {/* Order Items Table */}
        <h4 style={{ fontSize: '0.95rem', fontWeight: 600, marginBottom: '0.75rem' }}>Ordered Items</h4>
        <div style={{ border: '1px solid var(--gray-200)', borderRadius: 'var(--radius)', overflow: 'hidden', marginBottom: '1.25rem' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead style={{ background: 'var(--gray-100)', textAlign: 'left' }}>
              <tr>
                <th style={{ padding: '0.6rem 0.75rem' }}>Product</th>
                <th style={{ padding: '0.6rem 0.75rem' }}>Qty</th>
                <th style={{ padding: '0.6rem 0.75rem' }}>Price Snapshot</th>
                <th style={{ padding: '0.6rem 0.75rem', textAlign: 'right' }}>Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {order.items?.map((item) => (
                <tr key={item.id} style={{ borderBottom: '1px solid var(--gray-100)' }}>
                  <td style={{ padding: '0.6rem 0.75rem', fontWeight: 500 }}>
                    {item.product?.title || `Product ID: ${item.productId}`}
                    {item.seller?.fullName && (
                      <div style={{ fontSize: '0.75rem', fontWeight: 400, color: 'var(--gray-500)' }}>
                        Seller: {item.seller.fullName}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>{item.quantity}</td>
                  <td style={{ padding: '0.6rem 0.75rem' }}>${parseFloat(item.unitPrice).toFixed(2)}</td>
                  <td style={{ padding: '0.6rem 0.75rem', textAlign: 'right', fontWeight: 600 }}>
                    ${parseFloat(item.subtotal).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot style={{ background: 'var(--gray-50)', fontWeight: 700 }}>
              <tr>
                <td colSpan="3" style={{ padding: '0.75rem', textAlign: 'right' }}>Total Order Amount:</td>
                <td style={{ padding: '0.75rem', textAlign: 'right', color: 'var(--primary)', fontSize: '1rem' }}>
                  ${parseFloat(order.totalAmount).toFixed(2)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* State Machine Transition Actions */}
        <div style={{ borderTop: '1px solid var(--gray-200)', paddingTop: '1rem', marginBottom: '1.25rem' }}>
          <h4 style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--gray-700)', marginBottom: '0.75rem' }}>
            Permitted State Actions
          </h4>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {/* Admin can fail an order stuck in CREATED */}
            {isAdmin && order.status === 'CREATED' && (
              <button
                onClick={() => handleTransition('FAILED', 'Administrator marked unreserved order as failed.')}
                disabled={transitioning}
                className="btn btn-danger btn-sm"
              >
                {transitioning ? 'Updating...' : 'Mark Failed'}
              </button>
            )}

            {/* Customer can cancel if RESERVED */}
            {isCustomer && order.status === 'RESERVED' && (
              <button
                onClick={() => handleTransition('CANCELLED', 'Customer requested order cancellation.')}
                disabled={transitioning}
                className="btn btn-danger btn-sm"
              >
                {transitioning ? 'Updating...' : 'Cancel Order & Restock'}
              </button>
            )}

            {/* Seller or Admin can confirm, reject, or cancel if RESERVED */}
            {(isSeller || isAdmin) && order.status === 'RESERVED' && (
              <>
                <button
                  onClick={() => handleTransition('CONFIRMED', `${isAdmin ? 'Administrator' : 'Seller'} confirmed supplier fulfillment.`)}
                  disabled={transitioning}
                  className="btn btn-primary btn-sm"
                >
                  {transitioning ? 'Updating...' : 'Confirm Fulfillment (EXT Supplier)'}
                </button>
                <button
                  onClick={() => handleTransition('FAILED', `${isAdmin ? 'Administrator' : 'Seller'} marked supplier fulfillment failed.`)}
                  disabled={transitioning}
                  className="btn btn-danger btn-sm"
                >
                  {transitioning ? 'Updating...' : 'Reject / Fail & Restock'}
                </button>
                <button
                  onClick={() => handleTransition('CANCELLED', `${isAdmin ? 'Administrator' : 'Seller'} cancelled reserved order.`)}
                  disabled={transitioning}
                  className="btn btn-secondary btn-sm"
                >
                  {transitioning ? 'Updating...' : 'Cancel Order & Restock'}
                </button>
              </>
            )}

            {/* Seller or Admin can dispatch or cancel if CONFIRMED */}
            {(isSeller || isAdmin) && order.status === 'CONFIRMED' && (
              <>
                <button
                  onClick={() => handleTransition('SHIPPED', 'Seller packed and dispatched to carrier.')}
                  disabled={transitioning}
                  className="btn btn-primary btn-sm"
                >
                  {transitioning ? 'Updating...' : 'Mark Dispatched / Shipped (EXT Carrier)'}
                </button>
                <button
                  onClick={() => handleTransition('CANCELLED', `${isAdmin ? 'Administrator' : 'Seller'} cancelled confirmed order.`)}
                  disabled={transitioning}
                  className="btn btn-danger btn-sm"
                >
                  {transitioning ? 'Updating...' : 'Cancel Order & Restock'}
                </button>
              </>
            )}

            {/* Admin can mark DELIVERED if SHIPPED */}
            {isAdmin && order.status === 'SHIPPED' && (
              <button
                onClick={() => handleTransition('DELIVERED', 'Administrator confirmed carrier drop-off.')}
                disabled={transitioning}
                className="btn btn-secondary btn-sm"
              >
                {transitioning ? 'Updating...' : 'Confirm Drop-off (DELIVERED)'}
              </button>
            )}

            {/* Contextual read-only status notices */}
            {isCustomer && order.status === 'CONFIRMED' && (
              <span style={{ fontSize: '0.8rem', color: 'var(--gray-500)' }}>
                Supplier confirmed this order. Customers can no longer cancel after confirmation.
              </span>
            )}
            {(isCustomer || isSeller) && order.status === 'SHIPPED' && (
              <span style={{ fontSize: '0.8rem', color: 'var(--gray-500)' }}>
                Package is in transit. Awaiting carrier/admin delivery confirmation.
              </span>
            )}

            {/* If terminal state */}
            {['DELIVERED', 'CANCELLED', 'FAILED'].includes(order.status) && (
              <span style={{ fontSize: '0.8rem', color: 'var(--gray-500)' }}>
                This order has reached its final state ({order.status}). No further transitions are permitted.
              </span>
            )}
          </div>
        </div>

        {/* State History Audit Trail */}
        <div>
          <h4 style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--gray-700)', marginBottom: '0.5rem' }}>
            State Transition Audit Trail
          </h4>
          <div style={{ maxHeight: '140px', overflowY: 'auto', border: '1px solid var(--gray-200)', borderRadius: '6px', fontSize: '0.75rem' }}>
            {sortedHistory.map((h) => (
              <div key={h.id} style={{ padding: '0.4rem 0.6rem', borderBottom: '1px solid var(--gray-100)', display: 'flex', justifyContent: 'space-between' }}>
                <div>
                  <strong style={{ color: 'var(--primary)' }}>{h.fromState}</strong> → <strong style={{ color: 'var(--success)' }}>{h.toState}</strong>
                  <span style={{ color: 'var(--gray-500)', marginLeft: '0.5rem' }}>({h.reason || 'Transitioned'})</span>
                </div>
                <div style={{ color: 'var(--gray-500)' }}>
                  by <strong>{h.triggeredByActorRole}</strong> at {new Date(h.createdAt).toLocaleTimeString()}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
