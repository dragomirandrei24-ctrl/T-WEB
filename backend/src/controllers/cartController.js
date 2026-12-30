import { Cart } from '../models/Cart.js';
import { CartItem } from '../models/CartItem.js';
import { Product } from '../models/Product.js';

export async function getOrCreateCart(userId) {
  let [cart] = await Cart.findOrCreate({
    where: { customerId: userId }
  });
  return cart;
}

export async function getCart(req, res, next) {
  try {
    const cart = await getOrCreateCart(req.user.id);

    const fullCart = await Cart.findByPk(cart.id, {
      include: [
        {
          model: CartItem,
          as: 'items',
          include: [
            {
              model: Product,
              as: 'product',
              attributes: ['id', 'title', 'price', 'stock', 'imageUrl', 'isActive']
            }
          ]
        }
      ]
    });

    const items = fullCart.items || [];
    let totalAmount = 0;
    let hasIssues = false;
    const enrichedItems = items.map((item) => {
      const product = item.product;
      const isAvailable = Boolean(product && product.isActive);
      const exceedsStock = Boolean(product && item.quantity > product.stock);
      if (!isAvailable || exceedsStock) {
        hasIssues = true;
      }
      const productPrice = product ? parseFloat(product.price) : 0;
      const subtotal = productPrice * item.quantity;
      totalAmount += subtotal;
      return {
        id: item.id,
        productId: item.productId,
        quantity: item.quantity,
        product,
        isAvailable,
        exceedsStock,
        subtotal: parseFloat(subtotal.toFixed(2))
      };
    });

    return res.status(200).json({
      cart: {
        id: fullCart.id,
        customerId: fullCart.customerId,
        items: enrichedItems,
        hasIssues,
        totalAmount: parseFloat(totalAmount.toFixed(2)),
        itemsCount: enrichedItems.reduce((acc, curr) => acc + curr.quantity, 0)
      }
    });
  } catch (err) {
    next(err);
  }
}

export async function addItem(req, res, next) {
  try {
    const { productId, quantity = 1 } = req.body;
    const parsedQty = typeof quantity === 'boolean' || quantity === null || quantity === '' ? NaN : Number(quantity);

    if (typeof productId !== 'string' || !productId.trim() || !Number.isInteger(parsedQty) || parsedQty <= 0) {
      return res.status(400).json({
        error: 'Valid productId and positive integer quantity are required.',
        code: 'VALIDATION_ERROR'
      });
    }
    const qty = parsedQty;

    const product = await Product.findByPk(productId);
    if (!product || !product.isActive) {
      return res.status(404).json({
        error: 'Product not found or currently unavailable.',
        code: 'PRODUCT_UNAVAILABLE'
      });
    }

    const cart = await getOrCreateCart(req.user.id);

    let cartItem = await CartItem.findOne({
      where: {
        cartId: cart.id,
        productId
      }
    });

    const newQuantity = cartItem ? cartItem.quantity + qty : qty;
    if (newQuantity > product.stock) {
      return res.status(400).json({
        error: `Cannot add ${qty} more. Available stock is ${product.stock}, currently in cart: ${cartItem ? cartItem.quantity : 0}.`,
        code: 'INSUFFICIENT_STOCK',
        availableStock: product.stock
      });
    }

    if (cartItem) {
      cartItem.quantity = newQuantity;
      await cartItem.save();
    } else {
      cartItem = await CartItem.create({
        cartId: cart.id,
        productId,
        quantity: qty
      });
    }

    return res.status(200).json({
      message: 'Item added to cart',
      item: cartItem
    });
  } catch (err) {
    next(err);
  }
}

export async function updateItem(req, res, next) {
  try {
    const { id } = req.params;
    const { quantity } = req.body;
    const parsedQty = typeof quantity === 'boolean' || quantity === null || quantity === '' || quantity === undefined
      ? NaN
      : Number(quantity);

    if (!Number.isInteger(parsedQty)) {
      return res.status(400).json({
        error: 'Valid integer quantity is required.',
        code: 'VALIDATION_ERROR'
      });
    }
    const qty = parsedQty;

    const cart = await getOrCreateCart(req.user.id);
    const cartItem = await CartItem.findOne({
      where: { id, cartId: cart.id },
      include: [{ model: Product, as: 'product' }]
    });

    if (!cartItem) {
      return res.status(404).json({
        error: 'Cart item not found',
        code: 'NOT_FOUND'
      });
    }

    if (qty <= 0) {
      await cartItem.destroy();
      return res.status(200).json({ message: 'Item removed from cart' });
    }

    if (!cartItem.product || !cartItem.product.isActive) {
      return res.status(400).json({
        error: 'Product is no longer available. Please remove it from your cart.',
        code: 'PRODUCT_UNAVAILABLE'
      });
    }

    if (qty > cartItem.product.stock) {
      return res.status(400).json({
        error: `Requested quantity (${qty}) exceeds available stock (${cartItem.product.stock}).`,
        code: 'INSUFFICIENT_STOCK',
        availableStock: cartItem.product.stock
      });
    }

    cartItem.quantity = qty;
    await cartItem.save();

    return res.status(200).json({
      message: 'Cart item updated',
      item: cartItem
    });
  } catch (err) {
    next(err);
  }
}

export async function removeItem(req, res, next) {
  try {
    const { id } = req.params;
    const cart = await getOrCreateCart(req.user.id);

    const deletedCount = await CartItem.destroy({
      where: { id, cartId: cart.id }
    });

    if (!deletedCount) {
      return res.status(404).json({
        error: 'Cart item not found',
        code: 'NOT_FOUND'
      });
    }

    return res.status(200).json({ message: 'Cart item removed successfully' });
  } catch (err) {
    next(err);
  }
}

export async function clearCart(req, res, next) {
  try {
    const cart = await getOrCreateCart(req.user.id);
    await CartItem.destroy({ where: { cartId: cart.id } });
    return res.status(200).json({ message: 'Cart cleared successfully' });
  } catch (err) {
    next(err);
  }
}
