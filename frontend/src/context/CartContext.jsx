import { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../api/client.js';
import { useAuth } from './AuthContext.jsx';

const CartContext = createContext(null);

export function CartProvider({ children }) {
  const { user } = useAuth();
  const [cart, setCart] = useState(null);
  const [loading, setLoading] = useState(false);

  const fetchCart = async () => {
    if (!user || user.role !== 'customer') {
      setCart(null);
      return;
    }
    try {
      setLoading(true);
      const res = await api.get('/cart');
      setCart(res.cart);
    } catch (err) {
      console.warn('Failed to fetch cart:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCart();
  }, [user]);

  const addToCart = async (productId, quantity = 1) => {
    await api.post('/cart/items', { productId, quantity });
    await fetchCart();
  };

  const updateQuantity = async (itemId, quantity) => {
    await api.put(`/cart/items/${itemId}`, { quantity });
    await fetchCart();
  };

  const removeFromCart = async (itemId) => {
    await api.del(`/cart/items/${itemId}`);
    await fetchCart();
  };

  const clearCart = async () => {
    await api.del('/cart');
    await fetchCart();
  };

  const checkout = async (shippingAddress) => {
    const res = await api.post('/orders', { shippingAddress });
    await fetchCart();
    return res.order;
  };

  const itemsCount = cart ? cart.itemsCount || 0 : 0;
  const totalAmount = cart ? cart.totalAmount || 0 : 0;

  return (
    <CartContext.Provider
      value={{
        cart,
        itemsCount,
        totalAmount,
        loading,
        fetchCart,
        addToCart,
        updateQuantity,
        removeFromCart,
        clearCart,
        checkout
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}
