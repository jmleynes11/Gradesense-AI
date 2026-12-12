const { verifySessionToken } = require("../services/sessionRevocation");
const User = require("../models/User");

async function protect(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.split(" ")[1] : null;

    if (!token) return res.status(401).json({ message: "No token provided" });

    const decoded = await verifySessionToken(token);
    const user = await User.findById(decoded.id);

    if (!user?.isActive || user.deletedAt) return res.status(401).json({ message: "User not authorized" });

    req.user = user;
    req.authToken = token;
    req.authClaims = decoded;
    next();
  } catch (error) {
    res.status(401).json({ message: "Invalid token" });
  }
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) return res.status(403).json({ message: "Access denied" });
    next();
  };
}

module.exports = { protect, authorize };
