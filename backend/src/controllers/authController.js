import { User } from '../models/User.js';
import { Cart } from '../models/Cart.js';
import { hashPassword, comparePassword, generateToken } from '../utils/security.js';

export async function register(req, res, next) {
  try {
    const { email, password, fullName, role = 'customer' } = req.body;

    if (
      typeof email !== 'string' || !email.trim() ||
      typeof password !== 'string' || !password ||
      typeof fullName !== 'string' || !fullName.trim()
    ) {
      return res.status(400).json({
        error: 'Email, password, and fullName are required.',
        code: 'VALIDATION_ERROR'
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        error: 'Password must be at least 6 characters long.',
        code: 'WEAK_PASSWORD'
      });
    }

    // Role check: Only customer or seller can be registered publicly
    const allowedRegistrationRoles = ['customer', 'seller'];
    if (!allowedRegistrationRoles.includes(role)) {
      return res.status(403).json({
        error: 'Self-registration is only permitted for customer or seller roles.',
        code: 'FORBIDDEN_ROLE'
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await User.findOne({ where: { email: normalizedEmail } });
    if (existingUser) {
      return res.status(409).json({
        error: 'User already exists with this email address.',
        code: 'USER_ALREADY_EXISTS'
      });
    }

    const passwordHash = await hashPassword(password);
    const user = await User.create({
      email: normalizedEmail,
      passwordHash,
      fullName: fullName.trim(),
      role
    });

    // Create an empty cart for customers
    if (role === 'customer') {
      await Cart.create({ customerId: user.id });
    }

    const token = generateToken({
      id: user.id,
      email: user.email,
      role: user.role
    });

    return res.status(201).json({
      message: 'User registered successfully',
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role
      }
    });
  } catch (err) {
    next(err);
  }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;

    if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
      return res.status(400).json({
        error: 'Email and password are required.',
        code: 'VALIDATION_ERROR'
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ where: { email: normalizedEmail } });
    if (!user) {
      return res.status(401).json({
        error: 'Invalid email or password.',
        code: 'INVALID_CREDENTIALS'
      });
    }

    const isMatch = await comparePassword(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({
        error: 'Invalid email or password.',
        code: 'INVALID_CREDENTIALS'
      });
    }

    const token = generateToken({
      id: user.id,
      email: user.email,
      role: user.role
    });

    return res.status(200).json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role
      }
    });
  } catch (err) {
    next(err);
  }
}

export async function getCurrentUser(req, res) {
  return res.status(200).json({
    user: {
      id: req.user.id,
      email: req.user.email,
      fullName: req.user.fullName,
      role: req.user.role
    }
  });
}
