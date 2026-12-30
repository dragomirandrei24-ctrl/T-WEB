import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useCart } from '../context/CartContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export function CartPage({ onOpenAuth }) {
  const { cart, loading, updateQuantity, removeFromCart, clearCart, checkout } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [shippingAddress, setShippingAddress] = useState('');
  const [checkingOut, setCheckingOut] = useState(false);
  const [busyItemId, setBusyItemId] = useState(null);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setShippingAddress('');
    setError(null);
  }, [user?.id]);

  if (!user) {
    return (
      <div className="container" style={{ textAlign: 'center', padding: '4rem 1rem' }}>
        <h2 style={{ marginBottom: '1rem' }}>Please Sign In</h2>
        <p style={{ color: 'var(--gray-500)', marginBottom: '1.5rem' }}>
          You must be logged in as a customer to manage your shopping cart.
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

  if (user.role !== 'customer') {
    return (
      <div className="container" style={{ textAlign: 'center', padding: '4rem 1rem' }}>
        <h2 style={{ marginBottom: '1rem' }}>Customer Cart Only</h2>
        <p style={{ color: 'var(--gray-500)', marginBottom: '1.5rem' }}>
          Shopping carts are available only for customer accounts (current role: {user.role}).
        </p>
        <Link to="/" className="btn btn-primary">Return to Catalog</Link>
      </div>
    );
  }

  const items = cart?.items || [];
  const hasCartIssues = Boolean(
    cart?.hasIssues ||
    items.some((i) => i.isAvailable === false || i.exceedsStock || !i.product?.isActive || i.quantity > (i.product?.stock ?? 0))
  );

  const handleUpdateQuantity = async (itemId, newQty) => {
    try {
      setBusyItemId(itemId);
      setError(null);
      await updateQuantity(itemId, newQty);
    } catch (err) {
      setError(err.message || 'Failed to update cart item quantity');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleRemoveItem = async (itemId) => {
    try {
      setBusyItemId(itemId);
      setError(null);
      await removeFromCart(itemId);
    } catch (err) {
      setError(err.message || 'Failed to remove item from cart');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleClearCart = async () => {
    try {
      setClearing(true);
      setError(null);
      await clearCart();
    } catch (err) {
      setError(err.message || 'Failed to clear cart');
    } finally {
      setClearing(false);
    }
  };

  const handleCheckout = async (e) => {
    e.preventDefault();
    if (hasCartIssues) {
      setError('Please remove unavailable items or adjust quantities exceeding stock before checking out.');
      return;
    }
    if (!shippingAddress.trim()) {
      setError('Please provide a valid shipping address.');
      return;
    }

    try {
      setCheckingOut(true);
      setError(null);
      const createdOrder = await checkout(shippingAddress.trim());
      navigate(`/orders?newOrder=${createdOrder.id}`);
    } catch (err) {
      setError(err.message || 'Checkout failed');
    } finally {
      setCheckingOut(false);
    }
  };

  return (
    <div className="container">
      <h1 style={{ fontSize: '1.75rem', fontWeight: 700, marginBottom: '1.5rem' }}>
        Your Shopping Cart
      </h1>

      {error && (
        <div style={{ padding: '1rem', background: 'var(--danger-light)', color: 'var(--danger)', borderRadius: 'var(--radius)', marginBottom: '1.5rem' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: '3rem 0', color: 'var(--gray-500)' }}>
          Loading your cart...
        </div>
      ) : items.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '3rem 1rem' }}>
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--gray-300)" strokeWidth="2" style={{ margin: '0 auto 1rem auto' }}>
            <circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/>
            <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>
          </svg>
          <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Your cart is empty</h2>
          <p style={{ color: 'var(--gray-500)', marginBottom: '1.5rem' }}>
            Explore our catalog and find top products from verified merchants.
          </p>
          <Link to="/" className="btn btn-primary">Browse Catalog</Link>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem', alignItems: 'start' }}>
          {/* Cart Items List */}
          <div className="card" style={{ padding: '0' }}>
            <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--gray-200)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600 }}>{items.length} Unique Item(s)</span>
              <button
                onClick={handleClearCart}
                disabled={clearing || checkingOut}
                className="btn btn-secondary btn-sm"
                style={{ color: 'var(--danger)' }}
              >
                {clearing ? 'Clearing...' : 'Clear All'}
              </button>
            </div>

            <div>
              {items.map((item) => {
                const isAvailable = Boolean(item.product && item.product.isActive);
                const availableStock = item.product?.stock ?? 0;
                const exceedsStock = isAvailable && item.quantity > availableStock;
                const isBusy = busyItemId === item.id || clearing || checkingOut;
                return (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex',
                      gap: '1rem',
                      padding: '1.25rem',
                      borderBottom: '1px solid var(--gray-100)',
                      alignItems: 'center',
                      background: !isAvailable || exceedsStock ? 'var(--danger-light)' : 'transparent'
                    }}
                  >
                    <img
                      src={item.product?.imageUrl || 'https://picsum.photos/seed/cart/100/100'}
                      alt={item.product?.title || 'Product'}
                      style={{ width: '64px', height: '64px', objectFit: 'cover', borderRadius: '6px', backgroundColor: 'var(--gray-100)', opacity: isAvailable ? 1 : 0.5 }}
                    />

                    <div style={{ flex: 1 }}>
                      <h4 style={{ fontSize: '0.95rem', fontWeight: 600 }}>{item.product?.title || 'Product'}</h4>
                      <div style={{ fontSize: '0.85rem', color: 'var(--gray-500)', marginTop: '0.2rem' }}>
                        Unit: ${parseFloat(item.product?.price || 0).toFixed(2)}
                      </div>
                      {!isAvailable && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--danger)', fontWeight: 600, marginTop: '0.2rem' }}>
                          No longer available — remove to proceed.
                        </div>
                      )}
                      {exceedsStock && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--danger)', fontWeight: 600, marginTop: '0.2rem' }}>
                          Only {availableStock} left in stock — reduce quantity to proceed.
                        </div>
                      )}
                    </div>

                    {/* Quantity Controls */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <button
                        onClick={() => handleUpdateQuantity(item.id, item.quantity - 1)}
                        disabled={isBusy}
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '0.2rem 0.5rem' }}
                      >
                        -
                      </button>
                      <span style={{ fontWeight: 600, minWidth: '24px', textAlign: 'center' }}>
                        {item.quantity}
                      </span>
                      <button
                        onClick={() => handleUpdateQuantity(item.id, item.quantity + 1)}
                        disabled={isBusy || !isAvailable || item.quantity >= availableStock}
                        title={!isAvailable ? 'Product unavailable' : item.quantity >= availableStock ? 'Maximum available stock reached' : 'Increase quantity'}
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '0.2rem 0.5rem', opacity: (!isAvailable || item.quantity >= availableStock) ? 0.45 : 1 }}
                      >
                        +
                      </button>
                    </div>

                    <div style={{ fontWeight: 700, minWidth: '70px', textAlign: 'right' }}>
                      ${parseFloat(item.subtotal || 0).toFixed(2)}
                    </div>

                    <button
                      onClick={() => handleRemoveItem(item.id)}
                      disabled={isBusy}
                      className="btn btn-secondary btn-sm"
                      style={{ color: 'var(--danger)', padding: '0.3rem' }}
                      title="Remove item"
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Checkout Panel */}
          <div className="card">
            <h3 style={{ fontSize: '1.15rem', fontWeight: 600, marginBottom: '1rem' }}>Order Summary</h3>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', color: 'var(--gray-700)' }}>
              <span>Items Total ({cart.itemsCount})</span>
              <span>${parseFloat(cart.totalAmount || 0).toFixed(2)}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem', color: 'var(--gray-700)' }}>
              <span>Simulated Delivery</span>
              <span style={{ color: 'var(--success)', fontWeight: 600 }}>FREE</span>
            </div>

            <div style={{ borderTop: '1px solid var(--gray-200)', paddingTop: '0.75rem', marginBottom: '1.25rem', display: 'flex', justifyContent: 'space-between', fontSize: '1.2rem', fontWeight: 700 }}>
              <span>Total Payable</span>
              <span style={{ color: 'var(--primary)' }}>${parseFloat(cart.totalAmount || 0).toFixed(2)}</span>
            </div>

            {hasCartIssues && (
              <div style={{ padding: '0.65rem 0.85rem', background: 'var(--danger-light)', color: 'var(--danger)', borderRadius: 'var(--radius)', marginBottom: '1rem', fontSize: '0.85rem', fontWeight: 500 }}>
                Resolve unavailable or over-stock items in your cart before placing an order.
              </div>
            )}

            <form onSubmit={handleCheckout}>
              <div className="form-group">
                <label className="form-label">Delivery Address *</label>
                <textarea
                  className="form-control"
                  rows="3"
                  placeholder="Enter complete shipping address (Street, City, Postal Code)..."
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  disabled={checkingOut}
                  required
                />
              </div>

              <button
                type="submit"
                disabled={checkingOut || clearing || hasCartIssues || !shippingAddress.trim()}
                className="btn btn-primary"
                style={{ width: '100%', padding: '0.75rem', fontSize: '1rem', opacity: (checkingOut || clearing || hasCartIssues || !shippingAddress.trim()) ? 0.6 : 1 }}
              >
                {checkingOut ? 'Reserving Stock & Placing Order...' : 'Place Order (STA + EXT)'}
              </button>
            </form>

            <div style={{ marginTop: '1rem', fontSize: '0.75rem', color: 'var(--gray-500)', lineHeight: '1.4' }}>
              🔒 <strong>STA Invariant Guarantee:</strong> Product stock will be atomically verified and decremented in a single database transaction. Then the resilient external supplier client will asynchronously confirm fulfillment.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
