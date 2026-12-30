import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useCart } from '../context/CartContext.jsx';

export function Navbar({ onOpenAuth }) {
  const { user, logout } = useAuth();
  const { itemsCount } = useCart();
  const location = useLocation();
  const navigate = useNavigate();

  const isActive = (path) => location.pathname === path;
  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <nav className="navbar">
      <div className="nav-content">
        <Link to="/" className="brand">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/>
            <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/>
            <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/>
            <path d="M2 7h20"/>
          </svg>
          Marketplace
        </Link>

        <div className="nav-links">
          <Link to="/" className={`nav-item ${isActive('/') ? 'active' : ''}`}>
            Catalog
          </Link>

          {user && (
            <Link to="/orders" className={`nav-item ${isActive('/orders') ? 'active' : ''}`}>
              Orders
            </Link>
          )}

          {user && (user.role === 'seller' || user.role === 'admin') && (
            <Link to="/seller" className={`nav-item ${isActive('/seller') ? 'active' : ''}`}>
              Seller Dashboard
            </Link>
          )}

          {user && user.role === 'customer' && (
            <Link to="/cart" className={`btn btn-secondary btn-sm ${isActive('/cart') ? 'active' : ''}`} style={{ position: 'relative' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/>
                <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>
              </svg>
              Cart
              {itemsCount > 0 && (
                <span style={{
                  background: 'var(--primary)',
                  color: 'white',
                  borderRadius: '9999px',
                  padding: '0.1rem 0.4rem',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  marginLeft: '0.25rem'
                }}>
                  {itemsCount}
                </span>
              )}
            </Link>
          )}

          {user ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div className="user-pill">
                <span>{user.fullName}</span>
                <span className={`role-tag ${user.role}`}>{user.role}</span>
              </div>
              <button onClick={handleLogout} className="btn btn-secondary btn-sm">
                Logout
              </button>
            </div>
          ) : (
            <button onClick={onOpenAuth} className="btn btn-primary btn-sm">
              Sign In / Register
            </button>
          )}
        </div>
      </div>
    </nav>
  );
}
