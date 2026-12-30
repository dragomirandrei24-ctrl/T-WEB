import { useState, useEffect, useRef } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useCart } from '../context/CartContext.jsx';

export function CatalogPage({ onOpenAuth }) {
  const { user } = useAuth();
  const { addToCart } = useCart();

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [pagination, setPagination] = useState({ currentPage: 1, totalPages: 1, totalItems: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters & Sorting state
  const [selectedCategory, setSelectedCategory] = useState('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [appliedFilters, setAppliedFilters] = useState({ search: '', minPrice: '', maxPrice: '' });
  const [page, setPage] = useState(1);
  const [addingId, setAddingId] = useState(null);
  const [notification, setNotification] = useState(null);
  const toastTimerRef = useRef(null);
  const prevUserIdRef = useRef(user?.id);

  const hasActiveFilters = Boolean(
    selectedCategory ||
    search ||
    minPrice ||
    maxPrice ||
    sortBy !== 'newest' ||
    appliedFilters.search ||
    appliedFilters.minPrice ||
    appliedFilters.maxPrice
  );

  // Clear transient banners on auth change; reset filters on logout
  useEffect(() => {
    setError(null);
    setNotification(null);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    if (prevUserIdRef.current && !user?.id) {
      setSelectedCategory('');
      setSearch('');
      setMinPrice('');
      setMaxPrice('');
      setSortBy('newest');
      setPage(1);
      setAppliedFilters({ search: '', minPrice: '', maxPrice: '' });
    }
    prevUserIdRef.current = user?.id;
  }, [user?.id]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Fetch categories on mount
  useEffect(() => {
    async function loadCategories() {
      try {
        const res = await api.get('/products/categories');
        setCategories(res.categories || []);
      } catch (err) {
        console.warn('Failed to load categories:', err.message);
      }
    }
    loadCategories();
  }, []);

  // Fetch products on filter/page change (single source of truth)
  useEffect(() => {
    let cancelled = false;
    async function loadProducts() {
      try {
        setLoading(true);
        setError(null);

        const params = new URLSearchParams();
        params.set('page', page);
        params.set('limit', '12');
        if (selectedCategory) params.set('category', selectedCategory);
        if (appliedFilters.search) params.set('search', appliedFilters.search);
        if (sortBy) params.set('sortBy', sortBy);
        if (appliedFilters.minPrice) params.set('minPrice', appliedFilters.minPrice);
        if (appliedFilters.maxPrice) params.set('maxPrice', appliedFilters.maxPrice);

        const res = await api.get(`/products?${params.toString()}`);
        if (!cancelled) {
          setProducts(res.products || []);
          setPagination(res.pagination || { currentPage: 1, totalPages: 1, totalItems: 0 });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Error loading products catalog');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    loadProducts();
    return () => { cancelled = true; };
  }, [page, selectedCategory, sortBy, appliedFilters]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const parsedMin = minPrice ? parseFloat(minPrice) : null;
    const parsedMax = maxPrice ? parseFloat(maxPrice) : null;
    if ((parsedMin !== null && parsedMin < 0) || (parsedMax !== null && parsedMax < 0)) {
      setError('Prices cannot be negative.');
      return;
    }
    if (parsedMin !== null && parsedMax !== null && parsedMin > parsedMax) {
      setError('Minimum price cannot exceed maximum price.');
      return;
    }
    setPage(1);
    setAppliedFilters({
      search: search.trim(),
      minPrice: minPrice.trim(),
      maxPrice: maxPrice.trim()
    });
  };

  const handleResetFilters = () => {
    setSelectedCategory('');
    setSearch('');
    setMinPrice('');
    setMaxPrice('');
    setSortBy('newest');
    setPage(1);
    setError(null);
    setAppliedFilters({ search: '', minPrice: '', maxPrice: '' });
  };

  const handleAddToCart = async (product) => {
    if (!user) {
      if (onOpenAuth) {
        onOpenAuth();
      } else {
        setError('Please sign in as a customer to add items to your cart.');
      }
      return;
    }
    if (user.role !== 'customer') {
      setError('Only customer accounts can purchase items. Switch to a Customer account to use the cart.');
      return;
    }

    try {
      setAddingId(product.id);
      setError(null);
      await addToCart(product.id, 1);
      setNotification(`Added "${product.title}" to cart!`);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setNotification(null), 3000);
    } catch (err) {
      setError(err.message || 'Failed to add item to cart');
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="container">
      {/* Header Banner */}
      <div style={{ marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 700 }}>Marketplace Catalog</h1>
          <p style={{ color: 'var(--gray-500)', fontSize: '0.9rem' }}>
            Showing {pagination.totalItems} available products with real-time stock sync
          </p>
        </div>

        {notification && (
          <div style={{
            background: 'var(--success-light)',
            color: 'var(--success)',
            padding: '0.5rem 1rem',
            borderRadius: 'var(--radius)',
            fontSize: '0.9rem',
            fontWeight: 500
          }}>
            {notification}
          </div>
        )}
      </div>

      {/* Filter and Search Bar */}
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <form onSubmit={handleSearchSubmit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', alignItems: 'end' }}>
          <div>
            <label className="form-label">Search Keywords</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. Wireless, Coffee, Novel..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div>
            <label className="form-label">Category</label>
            <select
              className="form-control"
              value={selectedCategory}
              onChange={(e) => { setSelectedCategory(e.target.value); setPage(1); }}
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.slug}>{c.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="form-label">Sort Order</label>
            <select
              className="form-control"
              value={sortBy}
              onChange={(e) => { setSortBy(e.target.value); setPage(1); }}
            >
              <option value="newest">Newest Additions</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="title_asc">Name: A to Z</option>
            </select>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <div style={{ flex: 1 }}>
              <label className="form-label" htmlFor="catalog-min-price">Min $</label>
              <input
                id="catalog-min-price"
                type="number"
                min="0"
                step="0.01"
                className="form-control"
                placeholder="0"
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label className="form-label" htmlFor="catalog-max-price">Max $</label>
              <input
                id="catalog-max-price"
                type="number"
                min="0"
                step="0.01"
                className="form-control"
                placeholder="500"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
              Apply Filters
            </button>
            {hasActiveFilters && (
              <button type="button" onClick={handleResetFilters} className="btn btn-secondary">
                Reset
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Error state */}
      {error && (
        <div style={{ padding: '1rem', background: 'var(--danger-light)', color: 'var(--danger)', borderRadius: 'var(--radius)', marginBottom: '1.5rem' }}>
          {error}
        </div>
      )}

      {/* Loading state */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '3rem 0', color: 'var(--gray-500)' }}>
          Loading products catalog...
        </div>
      ) : products.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '3rem 0', color: 'var(--gray-500)' }}>
          No products matched your search or filters.
        </div>
      ) : (
        /* Products Grid */
        <div className="grid-products">
          {products.map((product) => (
            <div key={product.id} className="card product-card">
              <img
                src={product.imageUrl || 'https://picsum.photos/seed/placeholder/400/300'}
                alt={product.title}
                className="product-img"
                loading="lazy"
              />

              <div style={{ display: 'flex', flexDirection: 'column', flex: 1, marginTop: '0.75rem' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)', textTransform: 'uppercase', fontWeight: 600 }}>
                  {product.category?.name || 'General'}
                </div>

                <h3 style={{ fontSize: '1rem', fontWeight: 600, margin: '0.25rem 0 0.5rem 0', flex: 1 }}>
                  {product.title}
                </h3>

                <p style={{ fontSize: '0.8rem', color: 'var(--gray-500)', marginBottom: '0.75rem', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                  {product.description}
                </p>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--gray-900)' }}>
                    ${parseFloat(product.price).toFixed(2)}
                  </div>

                  <span style={{
                    fontSize: '0.75rem',
                    padding: '0.2rem 0.5rem',
                    borderRadius: '4px',
                    fontWeight: 600,
                    background: product.stock > 5 ? 'var(--success-light)' : 'var(--danger-light)',
                    color: product.stock > 5 ? 'var(--success)' : 'var(--danger)'
                  }}>
                    {product.stock > 0 ? `${product.stock} in stock` : 'Out of stock'}
                  </span>
                </div>

                <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)', marginBottom: '0.75rem' }}>
                  Seller: <strong>{product.seller?.fullName || 'Merchant'}</strong>
                </div>

                {user && user.role !== 'customer' ? (
                  <button
                    disabled
                    className="btn btn-secondary"
                    style={{ width: '100%', opacity: 0.75, cursor: 'not-allowed' }}
                    title="Only customer accounts can add items to a cart."
                  >
                    {product.stock > 0 ? 'Customer Purchase Only' : 'Sold Out'}
                  </button>
                ) : (
                  <button
                    onClick={() => handleAddToCart(product)}
                    disabled={product.stock <= 0 || addingId === product.id}
                    className="btn btn-primary"
                    style={{ width: '100%', opacity: product.stock <= 0 ? 0.6 : 1 }}
                  >
                    {addingId === product.id ? 'Adding...' : product.stock > 0 ? 'Add to Cart' : 'Sold Out'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination Controls */}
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
    </div>
  );
}
