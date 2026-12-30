import { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { StateBadge } from '../components/StateBadge.jsx';
import { OrderDetailModal } from '../components/modals/OrderDetailModal.jsx';

export function OrdersPage({ onOpenAuth }) {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const newOrderId = searchParams.get('newOrder');

  const [orders, setOrders] = useState([]);
  const [pagination, setPagination] = useState({ currentPage: 1, totalPages: 1, totalItems: 0 });
  const [loading, setLoading] = useState(true);
  const [openingOrderId, setOpeningOrderId] = useState(null);
  const [error, setError] = useState(null);

  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const [page, setPage] = useState(1);
  const [selectedOrder, setSelectedOrder] = useState(null);

  const openOrderDetail = async (orderId) => {
    try {
      setOpeningOrderId(orderId);
      setError(null);
      const res = await api.get(`/orders/${orderId}`);
      setSelectedOrder(res.order);
    } catch (err) {
      setError(err.message || 'Failed to load order details');
    } finally {
      setOpeningOrderId(null);
    }
  };

  const loadOrders = async () => {
    try {
      setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      params.set('page', page);
      params.set('limit', '10');
      if (statusFilter) params.set('status', statusFilter);
      if (sortBy) params.set('sortBy', sortBy);

      const res = await api.get(`/orders?${params.toString()}`);
      setOrders(res.orders || []);
      setPagination(res.pagination || { currentPage: 1, totalPages: 1, totalItems: 0 });

      // If redirected from checkout with a new order ID, open modal once and clear query param
      if (newOrderId) {
        setSearchParams({}, { replace: true });
        await openOrderDetail(newOrderId);
      }
    } catch (err) {
      setError(err.message || 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedOrder(null);
    setOrders([]);
    setPagination({ currentPage: 1, totalPages: 1, totalItems: 0 });
    setStatusFilter('');
    setSortBy('newest');
    setPage(1);
    setError(null);
  }, [user?.id]);

  useEffect(() => {
    if (user) {
      loadOrders();
    }
  }, [user, page, statusFilter, sortBy]);

  if (!user) {
    return (
      <div className="container" style={{ textAlign: 'center', padding: '4rem 1rem' }}>
        <h2 style={{ marginBottom: '0.75rem' }}>Sign In Required</h2>
        <p style={{ color: 'var(--gray-500)', marginBottom: '1.5rem' }}>
          Please sign in to view your orders.
        </p>
        <div style={{ display: 'inline-flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center' }}>
          {onOpenAuth && (
            <button onClick={onOpenAuth} className="btn btn-primary">Sign In / Register</button>
          )}
          <Link to="/" className="btn btn-secondary">Return to Catalog</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 700 }}>
            {user.role === 'customer' ? 'My Orders' : user.role === 'seller' ? 'Seller Sales & Orders' : 'All Platform Orders'}
          </h1>
          <p style={{ color: 'var(--gray-500)', fontSize: '0.9rem' }}>
            {pagination.totalItems} orders tracked by the STA workflow state machine
          </p>
        </div>

        {/* Filters */}
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <select
            className="form-control"
            style={{ width: 'auto' }}
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          >
            <option value="">All Statuses</option>
            <option value="CREATED">CREATED</option>
            <option value="RESERVED">RESERVED</option>
            <option value="CONFIRMED">CONFIRMED</option>
            <option value="SHIPPED">SHIPPED</option>
            <option value="DELIVERED">DELIVERED</option>
            <option value="CANCELLED">CANCELLED</option>
            <option value="FAILED">FAILED</option>
          </select>

          <select
            className="form-control"
            style={{ width: 'auto' }}
            value={sortBy}
            onChange={(e) => { setSortBy(e.target.value); setPage(1); }}
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="total_desc">Highest Amount</option>
            <option value="total_asc">Lowest Amount</option>
          </select>
        </div>
      </div>

      {error && (
        <div style={{ padding: '1rem', background: 'var(--danger-light)', color: 'var(--danger)', borderRadius: 'var(--radius)', marginBottom: '1.5rem' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: '3rem 0', color: 'var(--gray-500)' }}>
          Loading orders...
        </div>
      ) : orders.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--gray-500)' }}>
          No orders found for the selected criteria.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {orders.map((order) => (
            <div key={order.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.35rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '1.05rem' }}>{order.orderNumber}</span>
                  <StateBadge status={order.status} />
                </div>

                <div style={{ fontSize: '0.85rem', color: 'var(--gray-500)' }}>
                  Placed: {new Date(order.createdAt).toLocaleDateString()} at {new Date(order.createdAt).toLocaleTimeString()}
                  {user.role !== 'customer' && ` • Buyer: ${order.customer?.fullName || 'Customer'}`}
                </div>

                <div style={{ fontSize: '0.85rem', marginTop: '0.35rem', color: 'var(--gray-700)' }}>
                  {order.items?.length || 0} item(s) • Total: <strong>${parseFloat(order.totalAmount).toFixed(2)}</strong>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <button
                  onClick={() => openOrderDetail(order.id)}
                  disabled={openingOrderId === order.id}
                  className="btn btn-secondary btn-sm"
                >
                  {openingOrderId === order.id ? 'Loading...' : 'View Details & Lifecycle'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem', marginTop: '2rem' }}>
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={!pagination.hasPrevPage}
            className="btn btn-secondary btn-sm"
          >
            ← Previous
          </button>
          <span style={{ fontSize: '0.9rem', color: 'var(--gray-700)', padding: '0 0.5rem' }}>
            Page {pagination.currentPage} of {pagination.totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
            disabled={!pagination.hasNextPage}
            className="btn btn-secondary btn-sm"
          >
            Next →
          </button>
        </div>
      )}

      {/* Order Detail Modal */}
      {selectedOrder && (
        <OrderDetailModal
          order={selectedOrder}
          user={user}
          onClose={() => setSelectedOrder(null)}
          onOrderUpdated={(updated) => {
            setSelectedOrder(updated);
            loadOrders();
          }}
        />
      )}
    </div>
  );
}
