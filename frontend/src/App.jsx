import { useState } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import { CartProvider } from './context/CartContext.jsx';
import { Navbar } from './components/Navbar.jsx';
import { AuthModal } from './components/modals/AuthModal.jsx';
import { CatalogPage } from './pages/CatalogPage.jsx';
import { CartPage } from './pages/CartPage.jsx';
import { OrdersPage } from './pages/OrdersPage.jsx';
import { SellerDashboardPage } from './pages/SellerDashboardPage.jsx';

export default function App() {
  const [authModalOpen, setAuthModalOpen] = useState(false);

  return (
    <BrowserRouter>
      <AuthProvider>
        <CartProvider>
          <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
            <Navbar onOpenAuth={() => setAuthModalOpen(true)} />

            <main style={{ flex: 1 }}>
              <Routes>
                <Route path="/" element={<CatalogPage onOpenAuth={() => setAuthModalOpen(true)} />} />
                <Route path="/cart" element={<CartPage onOpenAuth={() => setAuthModalOpen(true)} />} />
                <Route path="/orders" element={<OrdersPage onOpenAuth={() => setAuthModalOpen(true)} />} />
                <Route path="/seller" element={<SellerDashboardPage onOpenAuth={() => setAuthModalOpen(true)} />} />
              </Routes>
            </main>

            <footer style={{ borderTop: '1px solid var(--gray-200)', background: 'white', padding: '1.5rem 0', marginTop: '3rem' }}>
              <div className="container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', fontSize: '0.85rem', color: 'var(--gray-500)' }}>
                <div>
                  <strong>Marketplace & Order Management</strong> • Tehnologii Web • Dragomir Andrei-Silviu &amp; Dragomir Bogdan (Grupa 1078)
                </div>
                <div style={{ display: 'flex', gap: '0.75rem' }}>
                  <span className="badge" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}>STA State Machine</span>
                  <span className="badge" style={{ background: 'var(--purple-light)', color: 'var(--purple)' }}>EXT Fault Resilient</span>
                  <span className="badge" style={{ background: 'var(--gray-100)', color: 'var(--gray-700)' }}>Sequelize + SQLite</span>
                </div>
              </div>
            </footer>

            <AuthModal
              isOpen={authModalOpen}
              onClose={() => setAuthModalOpen(false)}
            />
          </div>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
