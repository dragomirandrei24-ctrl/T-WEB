import { Router } from 'express';
import {
  createOrder,
  getOrders,
  getOrderById,
  transitionOrder
} from '../controllers/orderController.js';
import { authenticate } from '../middlewares/auth.js';
import { authorizeRoles } from '../middlewares/rbac.js';

const router = Router();

router.use(authenticate);

// Customers can create orders from their cart
router.post('/', authorizeRoles('customer'), createOrder);

// All authenticated roles (customer, seller, admin) can list their allowed orders
router.get('/', getOrders);

// All authenticated roles can fetch an allowed order by id
router.get('/:id', getOrderById);

// Transition state
router.post('/:id/transitions', transitionOrder);

export default router;
