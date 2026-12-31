// Runs after authenticate. A token with a missing or unknown role is refused like any other.
export const requireRole =
  (...roles) =>
  (req, res, next) => {
    if (!roles.includes(req.user?.role)) return res.status(403).json({error: 'Forbidden'});
    next();
  };
