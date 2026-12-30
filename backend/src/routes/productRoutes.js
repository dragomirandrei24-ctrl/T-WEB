import { Router } from 'express';
import {
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
  getCategories
} from '../controllers/productController.js';
import { authenticate } from '../middlewares/auth.js';
import { authorizeRoles } from '../middlewares/rbac.js';

const router = Router();

router.get('/categories', getCategories);
router.get('/', getProducts);
router.get('/:id', getProductById);

router.post('/', authenticate, authorizeRoles('seller', 'admin'), createProduct);
router.put('/:id', authenticate, authorizeRoles('seller', 'admin'), updateProduct);
router.delete('/:id', authenticate, authorizeRoles('seller', 'admin'), deleteProduct);

export default router;
