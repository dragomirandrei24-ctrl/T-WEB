import { Op } from 'sequelize';
import { Product } from '../models/Product.js';
import { Category } from '../models/Category.js';
import { User } from '../models/User.js';

function isValidImageUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  const trimmed = url.trim();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('/');
}

function parsePositiveNumber(value) {
  if (value === undefined || value === null || value === '' || typeof value === 'boolean') return NaN;
  const num = Number(value);
  return Number.isFinite(num) ? num : NaN;
}

function parseNonNegativeInt(value) {
  if (value === undefined || value === null || value === '' || typeof value === 'boolean') return NaN;
  const num = Number(value);
  return Number.isInteger(num) && num >= 0 ? num : NaN;
}

export async function getProducts(req, res, next) {
  try {
    const {
      page = 1,
      limit = 20,
      category,
      minPrice,
      maxPrice,
      search,
      sellerId,
      sortBy = 'newest'
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const offset = (pageNum - 1) * limitNum;

    const where = { isActive: true };

    if (sellerId !== undefined && sellerId !== '') {
      if (typeof sellerId !== 'string' || !sellerId.trim()) {
        return res.status(400).json({
          error: 'sellerId must be a valid string.',
          code: 'VALIDATION_ERROR'
        });
      }
      where.sellerId = sellerId.trim();
    }

    let parsedMin = null;
    if (minPrice !== undefined && minPrice !== '') {
      parsedMin = parsePositiveNumber(minPrice);
      if (Number.isNaN(parsedMin) || parsedMin < 0) {
        return res.status(400).json({
          error: 'minPrice must be a valid non-negative number.',
          code: 'VALIDATION_ERROR'
        });
      }
      where.price = { ...(where.price || {}), [Op.gte]: parsedMin };
    }

    let parsedMax = null;
    if (maxPrice !== undefined && maxPrice !== '') {
      parsedMax = parsePositiveNumber(maxPrice);
      if (Number.isNaN(parsedMax) || parsedMax < 0) {
        return res.status(400).json({
          error: 'maxPrice must be a valid non-negative number.',
          code: 'VALIDATION_ERROR'
        });
      }
      where.price = { ...(where.price || {}), [Op.lte]: parsedMax };
    }

    if (parsedMin !== null && parsedMax !== null && parsedMin > parsedMax) {
      return res.status(400).json({
        error: 'minPrice cannot be greater than maxPrice.',
        code: 'VALIDATION_ERROR'
      });
    }

    if (typeof search === 'string' && search.trim()) {
      const term = search.trim();
      where[Op.or] = [
        { title: { [Op.like]: `%${term}%` } },
        { description: { [Op.like]: `%${term}%` } }
      ];
    }

    const categoryInclude = {
      model: Category,
      as: 'category',
      attributes: ['id', 'name', 'slug']
    };

    if (category) {
      categoryInclude.where = {
        [Op.or]: [{ id: category }, { slug: category }]
      };
    }

    let order = [['createdAt', 'DESC']];
    if (sortBy === 'price_asc') order = [['price', 'ASC']];
    else if (sortBy === 'price_desc') order = [['price', 'DESC']];
    else if (sortBy === 'title_asc') order = [['title', 'ASC']];
    else if (sortBy === 'oldest') order = [['createdAt', 'ASC']];

    const { count, rows } = await Product.findAndCountAll({
      where,
      include: [
        categoryInclude,
        {
          model: User,
          as: 'seller',
          attributes: ['id', 'fullName', 'email']
        }
      ],
      order,
      limit: limitNum,
      offset,
      distinct: true
    });

    const totalPages = Math.ceil(count / limitNum);

    return res.status(200).json({
      products: rows,
      pagination: {
        totalItems: count,
        totalPages,
        currentPage: pageNum,
        limit: limitNum,
        hasNextPage: pageNum < totalPages,
        hasPrevPage: pageNum > 1
      }
    });
  } catch (err) {
    next(err);
  }
}

export async function getProductById(req, res, next) {
  try {
    const { id } = req.params;

    const product = await Product.findByPk(id, {
      include: [
        { model: Category, as: 'category', attributes: ['id', 'name', 'slug'] },
        { model: User, as: 'seller', attributes: ['id', 'fullName', 'email'] }
      ]
    });

    if (!product || !product.isActive) {
      return res.status(404).json({
        error: 'Product not found',
        code: 'PRODUCT_NOT_FOUND'
      });
    }

    return res.status(200).json({ product });
  } catch (err) {
    next(err);
  }
}

export async function createProduct(req, res, next) {
  try {
    const { title, description, price, stock, categoryId, imageUrl } = req.body;

    if (typeof title !== 'string' || !title.trim() || price === undefined || stock === undefined || !categoryId) {
      return res.status(400).json({
        error: 'Title, price, stock, and categoryId are required.',
        code: 'VALIDATION_ERROR'
      });
    }

    const parsedPrice = parsePositiveNumber(price);
    if (Number.isNaN(parsedPrice) || parsedPrice <= 0) {
      return res.status(400).json({
        error: 'Price must be a valid number greater than 0.',
        code: 'VALIDATION_ERROR'
      });
    }

    const parsedStock = parseNonNegativeInt(stock);
    if (Number.isNaN(parsedStock)) {
      return res.status(400).json({
        error: 'Stock must be a non-negative integer.',
        code: 'VALIDATION_ERROR'
      });
    }

    if (imageUrl !== undefined && imageUrl !== '' && !isValidImageUrl(imageUrl)) {
      return res.status(400).json({
        error: 'imageUrl must use http://, https://, or a relative path.',
        code: 'VALIDATION_ERROR'
      });
    }

    const category = await Category.findByPk(categoryId);
    if (!category) {
      return res.status(400).json({
        error: 'Invalid categoryId provided.',
        code: 'INVALID_CATEGORY'
      });
    }

    const cleanTitle = title.trim();
    const product = await Product.create({
      sellerId: req.user.id,
      categoryId,
      title: cleanTitle,
      description,
      price: parseFloat(parsedPrice.toFixed(2)),
      stock: parsedStock,
      imageUrl: (imageUrl && imageUrl.trim()) || `https://picsum.photos/seed/${encodeURIComponent(cleanTitle)}/400/300`,
      isActive: true
    });

    return res.status(201).json({
      message: 'Product created successfully',
      product
    });
  } catch (err) {
    next(err);
  }
}

export async function updateProduct(req, res, next) {
  try {
    const { id } = req.params;
    const { title, description, price, stock, categoryId, imageUrl, isActive } = req.body;

    const product = await Product.findByPk(id);
    if (!product) {
      return res.status(404).json({
        error: 'Product not found',
        code: 'PRODUCT_NOT_FOUND'
      });
    }

    // Role / Object authorization: Only product seller or admin can update
    if (req.user.role !== 'admin' && product.sellerId !== req.user.id) {
      return res.status(403).json({
        error: 'You are not authorized to update this product.',
        code: 'FORBIDDEN'
      });
    }

    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({
          error: 'Title cannot be empty.',
          code: 'VALIDATION_ERROR'
        });
      }
      product.title = title.trim();
    }

    if (description !== undefined) product.description = description;

    if (price !== undefined) {
      const parsedPrice = parsePositiveNumber(price);
      if (Number.isNaN(parsedPrice) || parsedPrice <= 0) {
        return res.status(400).json({
          error: 'Price must be a valid number greater than 0.',
          code: 'VALIDATION_ERROR'
        });
      }
      product.price = parseFloat(parsedPrice.toFixed(2));
    }

    if (stock !== undefined) {
      const parsedStock = parseNonNegativeInt(stock);
      if (Number.isNaN(parsedStock)) {
        return res.status(400).json({
          error: 'Stock must be a non-negative integer.',
          code: 'VALIDATION_ERROR'
        });
      }
      product.stock = parsedStock;
    }

    if (categoryId !== undefined) {
      const category = await Category.findByPk(categoryId);
      if (!category) {
        return res.status(400).json({
          error: 'Invalid categoryId provided.',
          code: 'INVALID_CATEGORY'
        });
      }
      product.categoryId = categoryId;
    }

    if (imageUrl !== undefined) {
      if (imageUrl !== '' && !isValidImageUrl(imageUrl)) {
        return res.status(400).json({
          error: 'imageUrl must use http://, https://, or a relative path.',
          code: 'VALIDATION_ERROR'
        });
      }
      product.imageUrl = imageUrl.trim();
    }

    if (isActive !== undefined) {
      if (typeof isActive !== 'boolean') {
        return res.status(400).json({
          error: 'isActive must be a boolean.',
          code: 'VALIDATION_ERROR'
        });
      }
      product.isActive = isActive;
    }

    await product.save();

    return res.status(200).json({
      message: 'Product updated successfully',
      product
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteProduct(req, res, next) {
  try {
    const { id } = req.params;

    const product = await Product.findByPk(id);
    if (!product) {
      return res.status(404).json({
        error: 'Product not found',
        code: 'PRODUCT_NOT_FOUND'
      });
    }

    // Role / Object authorization: Only seller or admin
    if (req.user.role !== 'admin' && product.sellerId !== req.user.id) {
      return res.status(403).json({
        error: 'You are not authorized to delete this product.',
        code: 'FORBIDDEN'
      });
    }

    // Soft delete to protect relational order history integrity
    product.isActive = false;
    await product.save();

    return res.status(200).json({
      message: 'Product deactivated successfully'
    });
  } catch (err) {
    next(err);
  }
}

export async function getCategories(req, res, next) {
  try {
    const categories = await Category.findAll({
      order: [['name', 'ASC']]
    });
    return res.status(200).json({ categories });
  } catch (err) {
    next(err);
  }
}
