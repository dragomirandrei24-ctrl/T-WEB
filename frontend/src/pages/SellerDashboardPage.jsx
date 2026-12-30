import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export function SellerDashboardPage({ onOpenAuth }) {
  const { user } = useAuth();

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [pagination, setPagination] = useState({ currentPage: 1, totalPages: 1, totalItems: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const successTimerRef = useRef(null);

  // New product form
  const [showAddForm, setShowAddForm] = useState(false);
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('20');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState(null);
  const [editValues, setEditValues] = useState({ title: '', price: '', stock: '' });
  const [confirmDeactivateId, setConfirmDeactivateId] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [deactivatingId, setDeactivatingId] = useState(null);

  useEffect(() => {
    return () => {
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    };
  }, []);

  const loadSellerData = async (targetPage = page) => {
    try {
      setLoading(true);
      setError(null);

      const sellerQuery = user.role === 'admin' ? '' : `sellerId=${user.id}&`;
      const [catRes, prodRes] = await Promise.all([
        api.get('/products/categories'),
        api.get(`/products?${sellerQuery}page=${targetPage}&limit=20`)
      ]);

      setCategories(catRes.categories || []);
      setProducts(prodRes.products || []);
      setPagination(prodRes.pagination || { currentPage: 1, totalPages: 1, totalItems: 0 });
      if (catRes.categories?.length > 0 && !categoryId) {
        setCategoryId(catRes.categories[0].id);
      }
    } catch (err) {
      setError(err.message || 'Failed to load seller dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPage(1);
    setProducts([]);
    setEditingId(null);
    setConfirmDeactivateId(null);
    setShowAddForm(false);
    setError(null);
    setSuccess(null);
    if (successTimerRef.current) clearTimeout(successTimerRef.current);
  }, [user?.id]);

  useEffect(() => {
    if (user && (user.role === 'seller' || user.role === 'admin')) {
      setEditingId(null);
      setConfirmDeactivateId(null);
      loadSellerData(page);
    }
  }, [user, page]);

  if (!user || (user.role !== 'seller' && user.role !== 'admin')) {
    return (
      <div className="container" style={{ textAlign: 'center', padding: '4rem 1rem' }}>
        <h2 style={{ marginBottom: '0.75rem' }}>Seller Portal Access Restricted</h2>
        <p style={{ color: 'var(--gray-500)', marginBottom: '1.5rem' }}>
          You must be logged in as a verified seller or administrator to view this portal.
        </p>
        <div style={{ display: 'inline-flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center' }}>
          {!user && onOpenAuth && (
            <button onClick={onOpenAuth} className="btn btn-primary">Sign In / Register</button>
          )}
          <Link to="/" className="btn btn-secondary">Return to Catalog</Link>
        </div>
      </div>
    );
  }

  const showSuccessMessage = (msg) => {
    setSuccess(msg);
    if (successTimerRef.current) clearTimeout(successTimerRef.current);
    successTimerRef.current = setTimeout(() => setSuccess(null), 3000);
  };

  const handleCreateProduct = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setError(null);

      await api.post('/products', {
        title: title.trim(),
        categoryId,
        price: parseFloat(price),
        stock: parseInt(stock, 10),
        description,
        imageUrl: `https://picsum.photos/seed/${Date.now()}/400/300`
      });

      showSuccessMessage('Product listed successfully in marketplace catalog!');
      setTitle('');
      setPrice('');
      setStock('20');
      setDescription('');
      setShowAddForm(false);
      setPage(1);
      await loadSellerData(1);
    } catch (err) {
      setError(err.message || 'Failed to create product');
    } finally {
      setSubmitting(false);
    }
  };

  const startEditing = (product) => {
    setEditingId(product.id);
    setConfirmDeactivateId(null);
    setError(null);
    setEditValues({
      title: product.title,
      price: String(product.price),
      stock: String(product.stock)
    });
  };

  const startConfirmDeactivate = (productId) => {
    setConfirmDeactivateId(productId);
    setEditingId(null);
    setError(null);
  };

  const handleSaveEdit = async (productId) => {
    const parsedPrice = Number(editValues.price);
    const parsedStock = Number(editValues.stock);
    if (!editValues.title.trim()) {
      setError('Product title cannot be empty.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setError('Price must be greater than 0.');
      return;
    }
    if (!Number.isInteger(parsedStock) || parsedStock < 0) {
      setError('Stock must be a non-negative integer.');
      return;
    }

    try {
      setSavingId(productId);
      setError(null);
      await api.put(`/products/${productId}`, {
        title: editValues.title.trim(),
        price: parsedPrice,
        stock: parsedStock
      });
      setEditingId(null);
      showSuccessMessage('Product updated successfully.');
      await loadSellerData(page);
    } catch (err) {
      setError(err.message || 'Failed to update product');
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteProduct = async (productId) => {
    try {
      setDeactivatingId(productId);
      setError(null);
      await api.del(`/products/${productId}`);
      setConfirmDeactivateId(null);
      showSuccessMessage('Product deactivated successfully.');
      const nextPage = products.length === 1 && page > 1 ? page - 1 : page;
      if (nextPage !== page) {
        setPage(nextPage);
      } else {
        await loadSellerData(page);
      }
    } catch (err) {
      setError(err.message || 'Failed to deactivate product');
    } finally {
      setDeactivatingId(null);
    }
  };

  return (
    <div className="container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 700 }}>Seller Management Console</h1>
          <p style={{ color: 'var(--gray-500)', fontSize: '0.9rem' }}>
            Manage your listed inventory, set pricing, and oversee orders.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <Link to="/orders" className="btn btn-secondary">
            Manage Orders
          </Link>
          <button
            onClick={() => {
              setShowAddForm((prev) => !prev);
              setEditingId(null);
              setConfirmDeactivateId(null);
              setError(null);
            }}
            className="btn btn-primary"
          >
            {showAddForm ? '✕ Close Form' : '+ List New Product'}
          </button>
        </div>
      </div>

      {success && (
        <div style={{ padding: '0.75rem 1rem', background: 'var(--success-light)', color: 'var(--success)', borderRadius: 'var(--radius)', marginBottom: '1.5rem', fontWeight: 500 }}>
          {success}
        </div>
      )}

      {error && (
        <div style={{ padding: '0.75rem 1rem', background: 'var(--danger-light)', color: 'var(--danger)', borderRadius: 'var(--radius)', marginBottom: '1.5rem' }}>
          {error}
        </div>
      )}

      {/* Add Product Form */}
      {showAddForm && (
        <div className="card" style={{ marginBottom: '1.5rem', background: 'var(--gray-50)', border: '1px solid var(--primary-light)' }}>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 600, marginBottom: '1rem' }}>Create New Marketplace Product</h3>
          <form onSubmit={handleCreateProduct}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
              <div>
                <label className="form-label">Product Title *</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="e.g. Ergonomic Office Chair"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="form-label">Category *</label>
                <select
                  className="form-control"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  required
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="form-label">Price ($ USD) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="form-control"
                  placeholder="49.99"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="form-label">Initial Stock Units *</label>
                <input
                  type="number"
                  min="0"
                  className="form-control"
                  placeholder="25"
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Detailed Description</label>
              <textarea
                className="form-control"
                rows="3"
                placeholder="Describe key features, specs, and materials..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="btn btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="btn btn-primary"
              >
                {submitting ? 'Publishing...' : 'Publish Product to Catalog'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Seller Products Table */}
      <div className="card" style={{ padding: 0 }}>
        <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid var(--gray-200)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ fontSize: '1.05rem', fontWeight: 600 }}>Your Active Inventory ({pagination.totalItems} Products)</h3>
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: '3rem 0', color: 'var(--gray-500)' }}>
            Loading seller inventory...
          </div>
        ) : products.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '3rem 0', color: 'var(--gray-500)' }}>
            You have not listed any products yet. Click "+ List New Product" to start.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
              <thead style={{ background: 'var(--gray-100)', textAlign: 'left' }}>
                <tr>
                  <th style={{ padding: '0.75rem 1rem' }}>Product</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Category</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Price</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Available Stock</th>
                  <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => {
                  const isEditing = editingId === p.id;
                  const isConfirmingDelete = confirmDeactivateId === p.id;
                  return (
                    <tr key={p.id} style={{ borderBottom: '1px solid var(--gray-100)' }}>
                      <td style={{ padding: '0.75rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <img
                          src={p.imageUrl || 'https://picsum.photos/seed/placeholder/60/60'}
                          alt={p.title}
                          style={{ width: '40px', height: '40px', objectFit: 'cover', borderRadius: '4px' }}
                        />
                        <div>
                          {isEditing ? (
                            <input
                              type="text"
                              className="form-control"
                              value={editValues.title}
                              onChange={(e) => setEditValues((v) => ({ ...v, title: e.target.value }))}
                              style={{ padding: '0.25rem 0.5rem', minWidth: '180px' }}
                            />
                          ) : (
                            <strong>{p.title}</strong>
                          )}
                          <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>ID: {p.id.substring(0, 8)}...</div>
                        </div>
                      </td>
                      <td style={{ padding: '0.75rem 1rem' }}>{p.category?.name || 'General'}</td>
                      <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={editValues.price}
                            onChange={(e) => setEditValues((v) => ({ ...v, price: e.target.value }))}
                            style={{ width: '85px', padding: '0.2rem 0.4rem', border: '1px solid var(--gray-300)', borderRadius: '4px' }}
                          />
                        ) : (
                          `$${parseFloat(p.price).toFixed(2)}`
                        )}
                      </td>
                      <td style={{ padding: '0.75rem 1rem' }}>
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            value={editValues.stock}
                            onChange={(e) => setEditValues((v) => ({ ...v, stock: e.target.value }))}
                            style={{ width: '75px', padding: '0.2rem 0.4rem', border: '1px solid var(--gray-300)', borderRadius: '4px' }}
                          />
                        ) : (
                          p.stock
                        )}
                      </td>
                      <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '0.4rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          {isEditing ? (
                            <>
                              <button
                                onClick={() => handleSaveEdit(p.id)}
                                disabled={savingId === p.id}
                                className="btn btn-primary btn-sm"
                              >
                                {savingId === p.id ? 'Saving...' : 'Save'}
                              </button>
                              <button
                                onClick={() => setEditingId(null)}
                                disabled={savingId === p.id}
                                className="btn btn-secondary btn-sm"
                              >
                                Cancel
                              </button>
                            </>
                          ) : isConfirmingDelete ? (
                            <>
                              <button
                                onClick={() => handleDeleteProduct(p.id)}
                                disabled={deactivatingId === p.id}
                                className="btn btn-danger btn-sm"
                              >
                                {deactivatingId === p.id ? 'Deactivating...' : 'Confirm Deactivate'}
                              </button>
                              <button
                                onClick={() => setConfirmDeactivateId(null)}
                                disabled={deactivatingId === p.id}
                                className="btn btn-secondary btn-sm"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button onClick={() => startEditing(p)} className="btn btn-secondary btn-sm">
                                Edit
                              </button>
                              <button
                                onClick={() => startConfirmDeactivate(p.id)}
                                className="btn btn-secondary btn-sm"
                                style={{ color: 'var(--danger)' }}
                              >
                                Deactivate
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {pagination.totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem', marginTop: '1.5rem' }}>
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
    </div>
  );
}
