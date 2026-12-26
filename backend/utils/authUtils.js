const jwt = require('jsonwebtoken');
const { JWT_SECRET, JWT_EXPIRES_IN } = process.env;

// Helper function to generate JWT token
const generateToken = (user) => {
  if (!JWT_SECRET || !JWT_EXPIRES_IN) {
    throw new Error('JWT_SECRET and JWT_EXPIRES_IN must be defined in environment variables');
  }

  return jwt.sign(
    { 
      id: user._id, 
      email: user.email, 
      name: user.name 
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
};

const optionalAuth = (req, res, next) => {
  req.user = null;
  if (req.headers['x-guest-mode'] === 'true') return next();

  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return next();

  jwt.verify(token, JWT_SECRET, (error, user) => {
    if (!error) req.user = user;
    next();
  });
};

const requireUser = (req, res, next) => {
  optionalAuth(req, res, () => {
    if (!req.user?.id) {
      return res.status(401).json({ message: 'Authentication required' });
    }
    next();
  });
};

module.exports = { generateToken, optionalAuth, requireUser };
